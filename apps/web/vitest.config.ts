import path from "node:path";
import { defineConfig } from "vitest/config";

const databaseUrl = process.env.TEST_DATABASE_URL ?? "postgres://agentpulse:agentpulse@localhost:5432/agentpulse_test";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "src"),
      "server-only": path.resolve(import.meta.dirname, "test/server-only-stub.ts"),
    },
  },
  test: {
    environment: "node",
    env: { DATABASE_URL: databaseUrl, AGENTPULSE_SECRET: "test-secret-test-secret-test-secret-0123", AGENTPULSE_WORKER: "false" },
    globalSetup: ["test/global-setup.ts"],
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
