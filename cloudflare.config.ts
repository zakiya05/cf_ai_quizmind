import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
  worker: {
    name: "cf-ai-quizmind",
    entrypoint: "./worker/index.ts",
    compatibilityDate: "2026-12-29",

    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },

    env: {
      AI: bindings.ai({
        dev: { remote: true },
      }),
    },

    exports: {
      QuizMemory: exports.durableObject({
        storage: "sqlite",
      }),
    },
  },
});