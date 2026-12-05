import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import locales from "../app/forms-locales.json" with { type: "json" };

const repository = "https://api.github.com/repos/AetherKiri/Aether";
const headers = {
  Accept: "application/vnd.github+json",
  ...(process.env.GITHUB_TOKEN ? { Authorization: "Bearer " + process.env.GITHUB_TOKEN } : {}),
};

async function github(path, accept = headers.Accept) {
  const response = await fetch(repository + path, {
    headers: { ...headers, Accept: accept },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(path + ": GitHub HTTP " + response.status);
  return response;
}

function nonempty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

export function normalizeTemplate(id, template) {
  if (!nonempty(template?.name) || !Array.isArray(template.body)) {
    throw new Error("Invalid issue template: " + id);
  }

  const fieldIds = new Set();
  const explicitIds = new Set(template.body.map((field) => field?.id).filter(Boolean));
  const fields = template.body.map(({ id: explicitId, type, attributes, validations }, index) => {
    if (type === "markdown" && nonempty(attributes?.value)) {
      return { type, value: attributes.value };
    }
    let fieldId = explicitId ?? "field-" + (index + 1);
    if (explicitId === undefined) {
      while (explicitIds.has(fieldId) || fieldIds.has(fieldId)) fieldId += "-";
    }
    if (
      !["input", "textarea", "dropdown", "checkboxes", "upload"].includes(type) ||
      typeof fieldId !== "string" || !/^[a-zA-Z0-9_-]+$/.test(fieldId) || fieldIds.has(fieldId) ||
      !nonempty(attributes?.label) ||
      Object.keys(validations ?? {}).some((key) => key !== "required" && !(type === "upload" && key === "accept"))
    ) {
      throw new Error("Unsupported field in " + id + ": " + (fieldId ?? type));
    }
    let choices = {};
    if (type === "dropdown" || type === "checkboxes") {
      const options = Array.isArray(attributes.options)
        ? attributes.options.map((option) => type === "checkboxes" ? option?.label : option)
        : [];
      if (!options.length || !options.every(nonempty) || new Set(options).size !== options.length) {
        throw new Error("Invalid options in " + id + ": " + fieldId);
      }
      choices = { options };
      if (type === "dropdown") {
        if (attributes.default !== undefined && (!Number.isInteger(attributes.default) || !options[attributes.default])) {
          throw new Error("Invalid default option in " + id + ": " + fieldId);
        }
        choices.multiple = attributes.multiple === true;
        choices.defaultValue = options[attributes.default] ?? "";
      }
      if (type === "checkboxes") {
        choices.requiredOptions = attributes.options
          .filter((option) => option.required === true)
          .map((option) => option.label);
      }
    }
    const defaultValue = ["input", "textarea"].includes(type) && typeof attributes.value === "string"
      ? attributes.value : undefined;
    fieldIds.add(fieldId);
    return {
      id: fieldId,
      type,
      label: attributes.label,
      description: (attributes.description ?? "")
        .replace("可粘贴日志，或拖入诊断包、截图、录像。", "可粘贴日志，或提供诊断包、截图、录像的公开链接。")
        .replace("Paste logs or attach a diagnostic archive, screenshots, or a recording.", "Paste logs or share a public link to a diagnostic archive, screenshots, or a recording.")
        .replace("可添加参考链接、截图或示意。", "可添加参考链接，或提供截图、示意图的公开链接。")
        .replace("Add reference links, screenshots, or sketches.", "Add reference links or share public links to screenshots or sketches."),
      placeholder: attributes.placeholder ?? "",
      required: validations?.required === true,
      ...(defaultValue !== undefined ? { defaultValue } : {}),
      ...(type === "textarea" && nonempty(attributes.render) ? { render: attributes.render } : {}),
      ...(type === "upload" && nonempty(validations?.accept) ? { accept: validations.accept } : {}),
      ...choices,
    };
  });

  return {
    id,
    name: template.name,
    description: template.description ?? "",
    titlePrefix: typeof template.title === "string" && /\s$/.test(template.title) ? template.title : "",
    defaultTitle: typeof template.title === "string" ? template.title.trimEnd() : "",
    issueType: template.type ?? null,
    labels: Array.isArray(template.labels) ? template.labels : [],
    assignees: Array.isArray(template.assignees) ? template.assignees : [],
    fields,
  };
}

function versionFor(templates) {
  return createHash("sha256").update(JSON.stringify(templates)).digest("hex");
}

const sources = locales.flatMap(({ code, bug, feature }) => [
  ["bug-" + code, bug],
  ["feature-" + code, feature],
]);

function isCompleteManifest(manifest) {
  return Array.isArray(manifest?.templates) &&
    manifest.templates.length === sources.length &&
    sources.every(([id]) => manifest.templates.some((template) => template?.id === id)) &&
    manifest.version === versionFor(manifest.templates);
}

async function fetchManifest(templateDir) {
  if (templateDir) {
    const templates = await Promise.all(sources.map(async ([id, filename]) =>
      normalizeTemplate(id, parse(await readFile(join(templateDir, filename), "utf8"))),
    ));
    return { version: versionFor(templates), templates };
  }

  const { sha } = await (await github("/commits/main")).json();
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error("Invalid Aether commit SHA");

  const templates = await Promise.all(sources.map(async ([id, filename]) => {
    const path = "/contents/.github/ISSUE_TEMPLATE/" + filename + "?ref=" + sha;
    const response = await github(path, "application/vnd.github.raw+json");
    return normalizeTemplate(id, parse(await response.text()));
  }));
  return { version: versionFor(templates), templates };
}

const manifestPath = new URL("../public/forms/templates.json", import.meta.url);

async function fallbackManifest() {
  try {
    const response = await fetch("https://aetherkiri.github.io/forms/templates.json", {
      signal: AbortSignal.timeout(5_000),
    });
    if (response.ok) {
      const manifest = await response.json();
      if (isCompleteManifest(manifest)) return manifest;
    }
  } catch {
    console.warn("Published forms snapshot unavailable. Using the bundled snapshot.");
  }
  const snapshot = JSON.parse(await readFile(manifestPath, "utf8"));
  if (!isCompleteManifest(snapshot)) throw new Error("The bundled feedback snapshot is incomplete");
  return snapshot;
}

async function sync() {
  const apiUrl = process.env.FORMS_API_URL?.trim() ?? "";
  const siteKey = process.env.FORMS_TURNSTILE_SITE_KEY?.trim() ?? "";
  if (Boolean(apiUrl) !== Boolean(siteKey) ||
      (apiUrl && (new URL(apiUrl).protocol !== "https:" || new URL(apiUrl).origin !== apiUrl))) {
    throw new Error("Set FORMS_API_URL to an HTTPS origin and FORMS_TURNSTILE_SITE_KEY to the public widget key");
  }

  let manifest;
  try {
    manifest = await fetchManifest(process.env.FORMS_TEMPLATE_DIR);
    console.log("Synchronized " + manifest.templates.length + " Aether Issue Forms.");
  } catch (error) {
    if (!process.argv.includes("--fallback")) throw error;
    console.warn("Template synchronization failed. Keeping the last available snapshot.", error.message);
    manifest = await fallbackManifest();
  }

  const output = (data) => JSON.stringify(data, null, 2) + "\n";
  await Promise.all([
    writeFile(manifestPath, output(manifest)),
    writeFile(new URL("../app/forms-settings.json", import.meta.url), output({ apiUrl, siteKey })),
  ]);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await sync();
}
