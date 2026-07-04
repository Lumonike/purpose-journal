const fs = require("fs");
const path = require("path");

// Parse .env without requiring dotenv as a dependency
function parseEnv(filePath) {
  const env = {};
  for (const line of fs.readFileSync(filePath, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const eq = t.indexOf("=");
    if (eq === -1) continue;
    const key = t.slice(0, eq).trim();
    const val = t.slice(eq + 1).trim().replace(/^"|"$/g, "");
    env[key] = val;
  }
  return env;
}

const e = parseEnv(path.resolve(__dirname, ".env"));

module.exports = {
  apps: [
    {
      name: "pj-backend",
      script: "./backend/src/index.js",
      env: {
        NODE_ENV: "production",
        DATABASE_URL: `postgres://${e.DB_USER}:${e.DB_PASSWORD}@localhost:5432/${e.DB_NAME}`,
        SESSION_SECRET: e.SESSION_SECRET,
        SMTP_HOST: e.SMTP_HOST,
        SMTP_PORT: e.SMTP_PORT,
        SMTP_USER: e.SMTP_USER,
        SMTP_PASS: e.SMTP_PASS,
        MAIL_FROM: e.MAIL_FROM,
        FRONTEND_URL: e.FRONTEND_URL,
        ENTRY_ENCRYPTION_KEY: e.ENTRY_ENCRYPTION_KEY,
        ADMIN_PASSWORD: e.ADMIN_PASSWORD,
      },
    },
    {
      name: "pj-frontend",
      script: "serve",
      args: `-s dist -l ${e.FRONTEND_URL?.match(/:(\d+)$/)?.[1] ?? "5173"}`,
      cwd: path.resolve(__dirname, "frontend"),
    },
  ],
};
