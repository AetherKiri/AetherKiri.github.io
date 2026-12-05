import { bindings, defineConfig, triggers } from "cf/config";
// @ts-expect-error cf handles Worker module imports at build time.
import * as entrypoint from "./index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "aether-website-feedback",
    compatibilityDate: "2026-12-01",
    entrypoint,
    workersDev: true,
    previewUrls: false,
    env: {
      DB: bindings.d1({ name: "aether-website-feedback" }),
      FORMS_ORIGIN: bindings.text("https://aetherkiri.github.io"),
      GITHUB_DISPATCH_TOKEN: bindings.secret(),
      FORMS_RUNNER_SECRET: bindings.secret(),
      TURNSTILE_SECRET: bindings.secret(),
    },
    triggers: [triggers.scheduled({ schedule: "*/5 * * * *" })],
  },
});
