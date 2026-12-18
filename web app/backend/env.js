const dns = require("dns");
const fs = require("fs");
const path = require("path");

try {
  if (typeof dns.setDefaultResultOrder === "function") {
    dns.setDefaultResultOrder("ipv4first");
  }
} catch { }

const BACKEND_DIR = __dirname;
const WEB_APP_DIR = path.resolve(__dirname, "..");

function redactSecrets(text) {
  return String(text || "")
    .replace(/\b(sb_(?:secret|publishable)_[A-Za-z0-9_-]{8,})\b/g, "[REDACTED_SUPABASE_KEY]")
    .replace(/\b(sk_[A-Za-z0-9_-]{8,})\b/g, "[REDACTED_ELEVENLABS_KEY]")
    .replace(/\b(AIza[A-Za-z0-9_-]{16,})\b/g, "[REDACTED_GEMINI_KEY]")
    .replace(/\b(eyJhbGciOi[A-Za-z0-9_.-]{16,})\b/g, "[REDACTED_JWT]")
    .replace(/\$2[aby]\$\d{2}\$[./A-Za-z0-9]{20,}/g, "[REDACTED_HASH]")
    .replace(/\bscrypt\$[0-9a-f]{16,}\$[0-9a-f]{32,}\b/gi, "[REDACTED_HASH]")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]{12,}/gi, "$1[REDACTED_TOKEN]");
}

function parseEnvFile(envPath) {
  if (!envPath || !fs.existsSync(envPath)) return false;
  try {
    if (!fs.statSync(envPath).isFile()) return false;
  } catch {
    return false;
  }
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1).trim();
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
  return true;
}

function loadEnv() {
  const customEnv = String(process.env.VANI_WEB_ENV_FILE || "").trim();
  if (customEnv) {
    parseEnvFile(path.resolve(customEnv));
  } else {
    parseEnvFile(path.join(BACKEND_DIR, ".env"));
  }
  for (const k of [
    "ALLOWED_ORIGIN",
    "GOOGLE_CLIENT_ID",
    "SESSION_SECRET",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_KEY",
    "SUPABASE_KEY",
    "GEMINI_API_KEY",
    "VANI_TTS_PROVIDER",
    "ELEVENLABS_API_KEY",
    "ELEVENLABS_VOICE_ID",
    "ELEVENLABS_MODEL_ID",
  ]) {
    if (typeof process.env[k] === "string") {
      process.env[k] = process.env[k].trim();
    }
  }
}

loadEnv();

module.exports = { BACKEND_DIR, WEB_APP_DIR, loadEnv, redactSecrets };
