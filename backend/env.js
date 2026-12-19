const dns = require("dns");
const fs = require("fs");
const os = require("os");
const path = require("path");

// Prefer IPv4 first on Windows so dual-stack DNS never stalls 8s+ on IPv6-only routes
try {
  if (typeof dns.setDefaultResultOrder === "function") {
    dns.setDefaultResultOrder("ipv4first");
  }
} catch {}

const BASE_DIR = path.resolve(__dirname, "..");

function redactSecrets(text) {
  return String(text || "")
    .replace(/\b(sk_[A-Za-z0-9_-]{8,})\b/g, "[REDACTED_ELEVENLABS_KEY]")
    .replace(/\b(AIza[A-Za-z0-9_-]{16,})\b/g, "[REDACTED_GEMINI_KEY]")
    .replace(/\b(eyJhbGciOi[A-Za-z0-9_.-]{16,})\b/g, "[REDACTED_JWT]")
    .replace(/(Bearer\s+)[A-Za-z0-9._-]{12,}/gi, "$1[REDACTED_TOKEN]");
}

function getLegacyEnvDir() {
  const localAppData =
    process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  return path.join(localAppData, ["Tuin", "AI"].join(""));
}

function getSecureEnvDir() {
  const localAppData =
    process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
  return path.join(localAppData, "VaniAI");
}

function getSecureEnvPath() {
  const customEnv = process.env.VANI_ENV_FILE || process.env.TUIN_ENV_FILE;
  if (customEnv) {
    return path.resolve(customEnv);
  }
  return path.join(getSecureEnvDir(), ".env");
}

function migrateLegacyStorageIfNeeded() {
  const customEnv = process.env.VANI_ENV_FILE || process.env.TUIN_ENV_FILE;
  if (customEnv) return;
  const legacyDir = getLegacyEnvDir();
  const targetDir = getSecureEnvDir();
  if (!fs.existsSync(legacyDir)) return;
  try {
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true, mode: 0o700 });
    }
    const legacyAuth = path.join(legacyDir, "auth.json");
    const targetAuth = path.join(targetDir, "auth.json");
    if (fs.existsSync(legacyAuth) && !fs.existsSync(targetAuth)) {
      fs.copyFileSync(legacyAuth, targetAuth);
    }
    const legacyEnv = path.join(legacyDir, ".env");
    const targetEnv = path.join(targetDir, ".env");
    if (fs.existsSync(legacyEnv) && !fs.existsSync(targetEnv)) {
      fs.copyFileSync(legacyEnv, targetEnv);
    }
  } catch {}
}

function parseAndApplyEnvFile(envPath) {
  if (!envPath || !fs.existsSync(envPath)) return false;
  let targetFile = envPath;
  try {
    const stat = fs.statSync(targetFile);
    if (stat.isDirectory()) {
      const nestedEnv = path.join(targetFile, ".env");
      if (fs.existsSync(nestedEnv) && fs.statSync(nestedEnv).isFile()) {
        targetFile = nestedEnv;
      } else {
        console.warn(`[ENV WARNING] Expected a .env file at '${targetFile}', but found a directory. Skipping it.`);
        return false;
      }
    } else if (!stat.isFile()) {
      return false;
    }
  } catch {
    return false;
  }
  const raw = fs.readFileSync(targetFile, "utf8");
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
    const voiceConfigKey = [
      "VANI_TTS_PROVIDER",
      "ELEVENLABS_API_KEY",
      "ELEVENLABS_VOICE_ID",
      "ELEVENLABS_MODEL_ID",
    ].includes(key);
    if (!(key in process.env) || (voiceConfigKey && !String(process.env[key] || "").trim())) {
      process.env[key] = val;
    }
  }
  return true;
}

function normalizeSmsEnvVars() {
  for (const k of ["VANI_SMS_WEBHOOK_URL", "VANI_SMS_API_KEY"]) {
    if (typeof process.env[k] === "string") {
      process.env[k] = process.env[k].trim();
    }
  }
}

function normalizeVoiceEnvVars() {
  for (const key of [
    "VANI_TTS_PROVIDER",
    "ELEVENLABS_API_KEY",
    "ELEVENLABS_VOICE_ID",
    "ELEVENLABS_MODEL_ID",
  ]) {
    if (typeof process.env[key] === "string") {
      process.env[key] = process.env[key].trim();
    }
  }
}

let _warnedOneDriveEnv = false;

function loadEnv() {
  migrateLegacyStorageIfNeeded();
  const secureEnvPath = getSecureEnvPath();
  const loadedSecure = parseAndApplyEnvFile(secureEnvPath);

  if (process.env.VANI_ENV_FILE || process.env.TUIN_ENV_FILE) {
    normalizeSmsEnvVars();
    normalizeVoiceEnvVars();
    return;
  }

  const workspaceEnvPath = path.join(BASE_DIR, ".env");
  const loadedWorkspace = parseAndApplyEnvFile(workspaceEnvPath);
  normalizeSmsEnvVars();
  normalizeVoiceEnvVars();

  if (
    loadedWorkspace &&
    !loadedSecure &&
    !_warnedOneDriveEnv &&
    BASE_DIR.toLowerCase().includes("onedrive")
  ) {
    _warnedOneDriveEnv = true;
    console.warn(
      `[SECURITY WARNING] Secrets loaded from OneDrive (${workspaceEnvPath}). Move your .env file outside OneDrive to ${secureEnvPath} for protection.`
    );
  }
}

loadEnv();

module.exports = { BASE_DIR, getSecureEnvDir, getSecureEnvPath, loadEnv, redactSecrets };

