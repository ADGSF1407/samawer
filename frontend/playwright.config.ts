import { defineConfig, devices } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const backend = path.resolve(process.cwd(), "..", "backend");
const database = path.join(os.tmpdir(), `samawer-playwright-${Date.now()}.db`);
const venvPython = path.join(
  backend,
  ".venv",
  process.platform === "win32" ? "Scripts\\python.exe" : "bin/python"
);
const pythonCommand = fs.existsSync(venvPython)
  ? `"${venvPython}" -m samawer`
  : "python -m samawer";

export default defineConfig({
  testDir: "./e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report", open: "never" }]
  ],
  use: {
    baseURL: "http://127.0.0.1:5001",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "retain-on-failure",
    ...devices["Desktop Chrome"]
  },
  webServer: {
    command: pythonCommand,
    cwd: backend,
    url: "http://127.0.0.1:5001/health",
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      SAMAWER_DATABASE: database,
      SAMAWER_SECRET_KEY: "playwright-secret",
      SAMAWER_ENV: "development"
    }
  }
});
