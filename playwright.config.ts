import { defineConfig } from "@playwright/test";

const baseURL = "http://localhost:5173";
export default defineConfig({
  testDir: "e2e",
  use: { baseURL },
  webServer: {
    command: "npm run dev",
    url: baseURL,
    reuseExistingServer: process.env.POKER_REUSE_DEV === "1",
  },
});
