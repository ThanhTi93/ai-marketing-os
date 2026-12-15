import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";

if (fs.existsSync(".env") && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(".env");
}

const isWindows = process.platform === "win32";
const timeZone = process.env.APP_TIMEZONE || "Asia/Ho_Chi_Minh";
const port = process.env.N8N_PORT || "5678";

const rawBaseUrl = process.env.AI_MARKETING_OS_BASE_URL || "http://localhost:3000";
const baseUrl =
  rawBaseUrl === "http://web:3000" ? "http://localhost:3000" : rawBaseUrl;

const env = {
  ...process.env,
  GENERIC_TIMEZONE: timeZone,
  TZ: timeZone,
  N8N_HOST: "localhost",
  N8N_PORT: port,
  N8N_PROTOCOL: "http",
  N8N_BLOCK_ENV_ACCESS_IN_NODE: "false",
  NODE_FUNCTION_ALLOW_BUILTIN: "crypto",
  AI_MARKETING_OS_BASE_URL: baseUrl,
  AI_MARKETING_OS_WEBHOOK_SECRET:
    process.env.AI_MARKETING_OS_WEBHOOK_SECRET ||
    process.env.N8N_WEBHOOK_SECRET ||
    "",
};

const hasGlobalN8n =
  spawnSync("n8n", ["--version"], {
    stdio: "ignore",
    shell: isWindows,
  }).status === 0;

const command = hasGlobalN8n ? "n8n" : "npx";
const args = hasGlobalN8n ? ["start"] : ["--yes", "n8n", "start"];

process.stdout.write(
  `[n8n:local] Starting n8n at http://localhost:${port} (baseUrl=${baseUrl}, mode=${hasGlobalN8n ? "global" : "npx"})...\n`,
);

const child = spawn(command, args, {
  env,
  stdio: "inherit",
  shell: isWindows,
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
