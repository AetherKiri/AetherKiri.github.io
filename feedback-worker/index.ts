import type { D1Database, ExecutionContext, ScheduledController } from "@cloudflare/workers-types";
import { fieldLimit, formAction, issueBodyLimit, issueTitleLimit, receiptIdPattern, requestByteLimit, type FormsManifest, type Receipt } from "../app/forms-model";

interface Env {
  DB: D1Database;
  FORMS_ORIGIN: string;
  GITHUB_DISPATCH_TOKEN: string;
  FORMS_RUNNER_SECRET: string;
  TURNSTILE_SECRET: string;
}

type Submission = {
  id: string;
  created_at: number;
  payload: string | null;
  issue_number: number | null;
  status: Receipt["status"];
};
const hour = 60 * 60 * 1000;
const maxAttempts = 3;
const retryDelay = 20 * 60 * 1000;
const dispatchUrl = "https://api.github.com/repos/AetherKiri/Aether/actions/workflows/website-feedback.yml/dispatches";

class HttpError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new HttpError(400, "invalid");
  return value as Record<string, unknown>;
}

async function readJson(request: Request, limit = requestByteLimit) {
  if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json" || !request.body) {
    throw new HttpError(400, "invalid");
  }
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let body = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > limit) {
        await reader.cancel();
        throw new HttpError(413, "too_large");
      }
      body += decoder.decode(value, { stream: true });
    }
    return object(JSON.parse(body + decoder.decode()));
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "invalid");
  } finally {
    reader.releaseLock();
  }
}

function publicReceipt(row: Submission): Receipt {
  return { id: row.id, status: row.status, issueNumber: row.issue_number };
}

function loadSubmission(env: Env, id: string) {
  return env.DB.prepare("SELECT id, created_at, payload, issue_number, status FROM submissions WHERE id = ?")
    .bind(id).first<Submission>();
}

async function verifyTurnstile(env: Env, token: string, ip: string) {
  const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
    method: "POST",
    body: new URLSearchParams({ secret: env.TURNSTILE_SECRET, response: token, remoteip: ip }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!response.ok) throw new HttpError(503, "unavailable");
  const result = await response.json() as { success?: boolean; action?: string; hostname?: string };
  if (result.success !== true || result.action !== formAction || result.hostname !== new URL(env.FORMS_ORIGIN).hostname) {
    throw new HttpError(403, "verification");
  }
}

async function issuePayload(env: Env, data: Record<string, unknown>, id: string) {
  const { version, template, title } = data;
  const fields = object(data.fields);
  if (typeof version !== "string" || !/^[a-f0-9]{64}$/.test(version) ||
      typeof template !== "string" || typeof title !== "string" || !title.trim() || /[\x00-\x1f\x7f]/.test(title) ||
      data.consent !== true) {
    throw new HttpError(400, "invalid");
  }

  const url = new URL("/forms/templates.json", env.FORMS_ORIGIN);
  url.searchParams.set("version", version);
  const response = await fetch(url, { signal: AbortSignal.timeout(7_000) });
  if (!response.ok) throw new HttpError(503, "unavailable");
  const manifest = await response.json() as FormsManifest;
  if (manifest.version !== version) throw new HttpError(409, "template_changed");
  const selected = manifest.templates.find((entry) => entry.id === template);
  if (!selected) throw new HttpError(400, "invalid");
  const fullTitle = selected.titlePrefix + title.trim();
  if (fullTitle.length > issueTitleLimit) throw new HttpError(400, "invalid");

  const sections = ["<!-- aether-website-feedback: " + id + " -->", "Submitted through the [Aether feedback form](https://aetherkiri.github.io/forms/)."];
  for (const field of selected.fields) {
    if (field.type === "markdown") continue;
    if (!Object.hasOwn(fields, field.id)) throw new HttpError(400, "invalid");
    const answer = fields[field.id];
    let value: string;
    if (field.type === "checkboxes" || field.multiple) {
      if (!Array.isArray(answer) || new Set(answer).size !== answer.length ||
          !answer.every((option) => typeof option === "string" && field.options?.includes(option)) ||
          !(field.requiredOptions ?? []).every((option) => answer.includes(option))) {
        throw new HttpError(400, "invalid");
      }
      value = answer.join(", ");
    } else {
      if (typeof answer !== "string") throw new HttpError(400, "invalid");
      value = answer.trim();
    }
    if ((field.required && !value) || value.length > fieldLimit ||
        (field.type === "dropdown" && !field.multiple && value && !field.options?.includes(value))) {
      throw new HttpError(400, "invalid");
    }

    if (field.type === "upload" && value) {
      for (const attachment of value.split(/\r\n?|\n/)) {
        if (!attachment.trim()) continue;
        const url = URL.parse(attachment.trim());
        if (url?.protocol !== "https:" || url.username || url.password || /\s/.test(attachment.trim())) {
          throw new HttpError(400, "attachment_url");
        }
      }
    }
    if (field.render && value) {
      const longestFence = Math.max(2, ...Array.from(value.matchAll(/~+/g), (match) => match[0].length));
      const fence = "~".repeat(longestFence + 1);
      const language = /^[a-zA-Z0-9_+#.-]{1,30}$/.test(field.render) ? field.render : "";
      sections.push("### " + field.label + "\n\n" + fence + language + "\n" + value + "\n" + fence);
      continue;
    }

    // Quote visitor text so it cannot alter the issue's headings or submission marker.
    const quoted = value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
      .replaceAll("@", "&#64;").split(/\r\n?|\n/).map((line) => "> " + line).join("\n");
    sections.push("### " + field.label + "\n\n" + (quoted || "_No response_"));
  }
  const body = sections.join("\n\n");
  if (body.length > issueBodyLimit) throw new HttpError(413, "too_large");
  return { title: fullTitle, body, type: selected.issueType, labels: selected.labels, assignees: selected.assignees };
}

async function dispatch(env: Env, id: string) {
  const now = Date.now();
  const claimed = await env.DB.prepare(
    "UPDATE submissions SET attempts = attempts + 1, dispatch_at = ? WHERE id = ? AND status = 'pending' AND attempts < ? AND dispatch_at <= ? RETURNING id",
  ).bind(now + retryDelay, id, maxAttempts, now).first();
  if (!claimed) return;

  try {
    const response = await fetch(dispatchUrl, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + env.GITHUB_DISPATCH_TOKEN,
        Accept: "application/vnd.github+json",
        "Content-Type": "application/json",
        "User-Agent": "Aether-website-feedback",
      },
      body: JSON.stringify({ ref: "main", inputs: { submission_id: id } }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) console.error("Feedback workflow dispatch", response.status);
  } catch {
    console.error("Feedback workflow dispatch timed out or could not connect");
  }
}

async function senderKey(env: Env, ip: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw", encoder.encode(env.FORMS_RUNNER_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const hash = await crypto.subtle.sign("HMAC", key, encoder.encode(ip));
  return btoa(String.fromCharCode(...new Uint8Array(hash)));
}

async function submit(request: Request, env: Env, context: ExecutionContext) {
  if (!env.GITHUB_DISPATCH_TOKEN || !env.FORMS_RUNNER_SECRET || !env.TURNSTILE_SECRET) {
    throw new HttpError(503, "unavailable");
  }

  const data = await readJson(request);
  const { id, token } = data;
  if (typeof id !== "string" || !receiptIdPattern.test(id) ||
      typeof token !== "string" || !token || token.length > 2048) {
    throw new HttpError(400, "invalid");
  }

  const ip = request.headers.get("CF-Connecting-IP") ?? "";
  await verifyTurnstile(env, token, ip);
  const existing = await loadSubmission(env, id);
  if (existing) return json(publicReceipt(existing), 202);

  const issue = await issuePayload(env, data, id);
  const sender = await senderKey(env, ip);
  const now = Date.now();
  const inserted = await env.DB.prepare(
    "INSERT INTO submissions (id, created_at, sender, payload, dispatch_at) SELECT ?, ?, ?, ?, ? " +
    "WHERE (SELECT count(*) FROM submissions WHERE sender = ? AND created_at >= ?) < 5 " +
    "AND (SELECT count(*) FROM submissions WHERE created_at >= ?) < 60 " +
    "ON CONFLICT (id) DO NOTHING RETURNING id",
  ).bind(id, now, sender, JSON.stringify(issue), now, sender, now - 24 * hour, now - 24 * hour).first();
  if (!inserted) {
    const row = await loadSubmission(env, id);
    if (row) return json(publicReceipt(row), 202);
    throw new HttpError(429, "rate_limit");
  }

  context.waitUntil(dispatch(env, id).catch(() => console.error("Could not reserve a feedback dispatch attempt")));
  return json({ id, status: "pending", issueNumber: null } satisfies Receipt, 202);
}

async function authorizedRunner(request: Request, env: Env) {
  if (!env.FORMS_RUNNER_SECRET) return false;
  const encoder = new TextEncoder();
  const [sent, expected] = await Promise.all(
    [request.headers.get("Authorization") ?? "", "Bearer " + env.FORMS_RUNNER_SECRET]
      .map((value) => crypto.subtle.digest("SHA-256", encoder.encode(value))),
  );
  const left = new Uint8Array(sent);
  const right = new Uint8Array(expected);
  let differences = 0;
  for (let index = 0; index < left.length; index++) differences |= left[index] ^ right[index];
  return differences === 0;
}

async function runner(request: Request, env: Env, id: string) {
  if (!(await authorizedRunner(request, env))) throw new HttpError(401, "unauthorized");
  if (request.method === "GET") {
    const row = await loadSubmission(env, id);
    if (!row) throw new HttpError(404, "missing");
    return json({
      ...publicReceipt(row),
      createdAt: new Date(row.created_at).toISOString(),
      issue: row.status === "pending" ? JSON.parse(row.payload ?? "null") : null,
    });
  }
  if (request.method === "PUT") {
    const { issueNumber } = await readJson(request, 1024);
    if (typeof issueNumber !== "number" || !Number.isSafeInteger(issueNumber) || issueNumber < 1) {
      throw new HttpError(400, "invalid");
    }
    const saved = await env.DB.prepare(
      "UPDATE submissions SET status = 'published', issue_number = ?, payload = NULL " +
      "WHERE id = ? AND (issue_number IS NULL OR issue_number = ?) RETURNING id",
    ).bind(issueNumber, id, issueNumber).first();
    if (!saved) throw new HttpError(409, "invalid");
    return json({ ok: true });
  }
  throw new HttpError(405, "method");
}

const worker = {
  async fetch(request: Request, env: Env, context: ExecutionContext) {
    const { pathname } = new URL(request.url);
    const origin = request.headers.get("Origin");
    const browser = pathname === "/submissions" || pathname.startsWith("/submissions/");
    const allowedOrigin = browser && origin === env.FORMS_ORIGIN;
    let response: Response;
    try {
      const id = pathname.slice(pathname.lastIndexOf("/") + 1);
      if (allowedOrigin && request.method === "OPTIONS") {
        response = new Response(null, { status: 204 });
      } else if (allowedOrigin && pathname === "/submissions" && request.method === "POST") {
        response = await submit(request, env, context);
      } else if (allowedOrigin && pathname === "/submissions/" + id && receiptIdPattern.test(id) && request.method === "GET") {
        const row = await loadSubmission(env, id);
        if (!row) throw new HttpError(404, "missing");
        response = json(publicReceipt(row));
      } else if (pathname === "/runner/" + id && receiptIdPattern.test(id)) {
        response = await runner(request, env, id);
      } else {
        throw new HttpError(404, "missing");
      }
    } catch (error) {
      if (error instanceof HttpError) response = json({ error: error.code }, error.status);
      else {
        console.error("Feedback handler failed");
        response = json({ error: "unavailable" }, 503);
      }
    }
    response.headers.set("Vary", "Origin");
    if (allowedOrigin) {
      response.headers.set("Access-Control-Allow-Origin", env.FORMS_ORIGIN);
      response.headers.set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
      response.headers.set("Access-Control-Allow-Headers", "Content-Type");
    }
    return response;
  },

  async scheduled(_event: ScheduledController, env: Env) {
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare(
        "UPDATE submissions SET status = 'failed', payload = NULL WHERE status = 'pending' AND attempts >= ? AND dispatch_at <= ?",
      ).bind(maxAttempts, now - hour),
      env.DB.prepare("DELETE FROM submissions WHERE created_at < ?").bind(now - 30 * 24 * hour),
    ]);
    const { results } = await env.DB.prepare(
      "SELECT id FROM submissions WHERE status = 'pending' AND attempts < ? AND dispatch_at <= ? ORDER BY dispatch_at LIMIT 20",
    ).bind(maxAttempts, now).all<{ id: string }>();
    await Promise.all(results.map(({ id }) => dispatch(env, id)));
  },
};

export default worker;
