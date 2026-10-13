import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  fullyParallel: false,
  workers: 3,
  timeout: 90000,
  use: {
    baseURL: process.env.TEST_BASE_URL || "http://127.0.0.1:8000",
    headless: true,
    ...(process.env.PLAYWRIGHT_CHANNEL
      ? { channel: process.env.PLAYWRIGHT_CHANNEL }
      : {}),
  },
  reporter: "list",
});
