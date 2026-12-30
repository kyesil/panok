import { defineConfig } from "vitest/config";

const PGURL = process.env.TEST_PGURL ?? "postgres://panok:panok@127.0.0.1:5436/panok_test";
export default defineConfig({
  test: {
    globalSetup: "./tests/setup.ts",
    env: { PGURL, APP_SECRET: "test-secret-test-secret-test-secret", APP_URL: "http://localhost:4321", ALLOW_SIGNUP: "false", RESEND_API_KEY: "", STORAGE_DRIVER: "local", UPLOAD_DIR: "./node_modules/.panok-test-uploads", CRON_SECRET: "cron", FCM_SERVICE_ACCOUNT: "" },
    // Some wait for each other (`alone`), and the wait counts.
    testTimeout: 60_000,
  },
});
