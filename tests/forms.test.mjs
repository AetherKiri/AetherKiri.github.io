import assert from "node:assert/strict";
import test from "node:test";
import { normalizeTemplate } from "../scripts/sync-forms.mjs";
import locales from "../app/forms-locales.json" with { type: "json" };
import manifest from "../public/forms/templates.json" with { type: "json" };

test("the bundled snapshot contains both localized forms for every supported language", () => {
  const expectedIds = locales.flatMap(({ code }) => ["bug-" + code, "feature-" + code]);
  assert.deepEqual(manifest.templates.map(({ id }) => id), expectedIds);
  for (const [kind, issueType] of [["bug", "Bug"], ["feature", "Feature"]]) {
    const templates = manifest.templates.filter(({ id }) => id.startsWith(kind + "-"));
    assert.equal(new Set(templates.map(({ name }) => name)).size, locales.length);
    const contract = (template) => template.fields.map(({ id, type, required }) => [id, type, required]);
    for (const template of templates) {
      assert.equal(template.issueType, issueType);
      assert.deepEqual(contract(template), contract(templates[0]));
    }
  }
});

test("normalizes each GitHub Issue Forms field and its configuration", () => {
  const template = normalizeTemplate("example", {
    name: "Example",
    title: "Pre-filled issue title",
    body: [
      { type: "markdown", attributes: { value: "## Instructions" } },
      { type: "input", attributes: { label: "Version", placeholder: "x.y.z", value: "1.2.3" } },
      { id: "field-2", type: "textarea", attributes: { label: "Log", value: "start", render: "shell" } },
      { id: "channels", type: "dropdown", attributes: { label: "Channels", options: ["Stable", "Preview"], multiple: true, default: 1 } },
      { id: "platform", type: "dropdown", attributes: { label: "Platform", options: ["Linux", "macOS"] } },
      { id: "checks", type: "checkboxes", attributes: { label: "Checks", options: [{ label: "Confirmed", required: true }, { label: "Optional" }] } },
      { id: "files", type: "upload", attributes: { label: "Attachments" }, validations: { accept: ".log,.zip", required: true } },
    ],
  });
  const [instructions, input, textarea, multiple, single, checkboxes, upload] = template.fields;
  assert.equal(template.titlePrefix, "");
  assert.equal(template.defaultTitle, "Pre-filled issue title");
  assert.deepEqual(instructions, { type: "markdown", value: "## Instructions" });
  assert.notEqual(input.id, textarea.id);
  assert.equal(input.defaultValue, "1.2.3");
  assert.equal(input.placeholder, "x.y.z");
  assert.equal(textarea.defaultValue, "start");
  assert.equal(textarea.render, "shell");
  assert.equal(multiple.multiple, true);
  assert.equal(multiple.defaultValue, "Preview");
  assert.equal(single.multiple, false);
  assert.deepEqual(checkboxes.options, ["Confirmed", "Optional"]);
  assert.deepEqual(checkboxes.requiredOptions, ["Confirmed"]);
  assert.equal(upload.type, "upload");
  assert.equal(upload.required, true);
  assert.equal(upload.accept, ".log,.zip");
});

test("keeps Aether title prefixes and rejects unsupported fields and invalid options", () => {
  assert.equal(normalizeTemplate("bug", { name: "Bug", title: "[Bug] ", body: [] }).titlePrefix, "[Bug] ");
  assert.throws(() => normalizeTemplate("bug", {
    name: "Bug",
    body: [{ type: "unknown", id: "platform", attributes: { label: "Platform" } }],
  }), /Unsupported field in bug: platform/);
  assert.throws(() => normalizeTemplate("bug", {
    name: "Bug",
    body: [{ type: "dropdown", id: "platform", attributes: { label: "Platform", options: ["Linux"], default: 1 } }],
  }), /Invalid default option in bug: platform/);
});
