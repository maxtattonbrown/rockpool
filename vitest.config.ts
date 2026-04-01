// ABOUTME: Vitest configuration for running tests inside Cloudflare workerd runtime.
// ABOUTME: Uses @cloudflare/vitest-pool-workers for real D1 access and Workers APIs.

import { defineWorkersConfig } from "@cloudflare/vitest-pool-workers/config";

export default defineWorkersConfig({
  test: {
    exclude: ["node_modules/**"],
    poolOptions: {
      workers: {
        wrangler: { configPath: "./wrangler.toml" },
        miniflare: {
          bindings: {
            ADMIN_SECRET: "test-admin-secret",
          },
        },
      },
    },
  },
});
