import { createHash } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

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
  const fields = template.body.map(({ id: fieldId, type, attributes, validations }) => {
    if (type === "markdown" && nonempty(attributes?.value)) {
      return { type, value: attributes.value };
    }
    if (
      !["input", "textarea", "dropdown", "checkboxes"].includes(type) ||
      !/^[a-zA-Z0-9_-]+$/.test(fieldId ?? "") || fieldIds.has(fieldId) ||
      !nonempty(attributes?.label) ||
      attributes.multiple || attributes.default !== undefined ||
      attributes.value !== undefined || Object.keys(validations ?? {}).some((key) => key !== "required")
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
      if (type === "checkboxes") {
        choices.requiredOptions = attributes.options
          .filter((option) => option.required === true)
          .map((option) => option.label);
      }
    }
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
      ...choices,
    };
  });

  return {
    id,
    name: template.name,
    description: template.description ?? "",
    titlePrefix: template.title ?? "",
    issueType: template.type ?? null,
    labels: Array.isArray(template.labels) ? template.labels : [],
    assignees: Array.isArray(template.assignees) ? template.assignees : [],
    fields,
  };
}

async function sync() {
  const { sha } = await (await github("/commits/main")).json();
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error("Invalid Aether commit SHA");

  const sources = [
    ["bug", "bug-report.yml"],
    ["feature", "feature_request.yml"],
  ];
  const templates = await Promise.all(sources.map(async ([id, filename]) => {
    const path = "/contents/.github/ISSUE_TEMPLATE/" + filename + "?ref=" + sha;
    const response = await github(path, "application/vnd.github.raw+json");
    return normalizeTemplate(id, parse(await response.text()));
  }));
  const version = createHash("sha256").update(JSON.stringify(templates)).digest("hex");
  const apiUrl = process.env.FORMS_API_URL?.trim() ?? "";
  const siteKey = process.env.FORMS_TURNSTILE_SITE_KEY?.trim() ?? "";
  if (Boolean(apiUrl) !== Boolean(siteKey) ||
      (apiUrl && (new URL(apiUrl).protocol !== "https:" || new URL(apiUrl).origin !== apiUrl))) {
    throw new Error("Set FORMS_API_URL to an HTTPS origin and FORMS_TURNSTILE_SITE_KEY to the public widget key");
  }

  const output = (data) => JSON.stringify(data, null, 2) + "\n";
  await Promise.all([
    writeFile(new URL("../public/forms/templates.json", import.meta.url), output({ version, templates })),
    writeFile(new URL("../app/forms-settings.json", import.meta.url), output({ apiUrl, siteKey })),
  ]);
  console.log("Synchronized " + templates.length + " Aether Issue Forms.");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await sync();
}
