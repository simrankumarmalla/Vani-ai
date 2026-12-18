const crypto = require("crypto");
const http = require("http");
const fs = require("fs");
const net = require("net");
const path = require("path");
const { BASE_DIR, redactSecrets } = require("./env");
const auth = require("./auth");
const brain = require("./brain");
const memory = require("./memory");
const tools = require("./tools");
const voice = require("./voice");

const PORT = parseInt(process.env.VANI_PORT || "5050", 10);
const FRONTEND_DIR = path.resolve(path.join(BASE_DIR, "frontend"));
const ASSETS_DIR = path.resolve(path.join(BASE_DIR, "assets"));

const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "X-Permitted-Cross-Domain-Policies": "none",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(self), microphone=(self), geolocation=(), payment=(), usb=(), interest-cohort=()",
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com/gsi/client",
    "style-src 'self' 'unsafe-inline' https://accounts.google.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: data:",
    "font-src 'self' data:",
    "frame-src 'self' https://accounts.google.com",
    "connect-src 'self' blob: data: https://accounts.google.com",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'none'",
  ].join("; "),
};

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  ".txt",
  ".md",
  ".js",
  ".py",
  ".html",
  ".css",
  ".json",
  ".pdf",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
]);

function validateAttachmentPayload(attachment) {
  if (!attachment) return { ok: true };
  if (typeof attachment !== "object") {
    return { ok: false, error: "Invalid attachment format." };
  }
  const fname = String(attachment.name || "").trim();
  const ext = path.extname(fname).toLowerCase();
  if (!ext || !ALLOWED_UPLOAD_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      error: `File type '${ext || "unknown"}' is not allowed. Supported: ${[...ALLOWED_UPLOAD_EXTENSIONS].join(", ")}`,
    };
  }
  const b64 = String(attachment.dataBase64 || "");
  if (!b64) return { ok: false, error: "Attachment data is empty." };
  const estimatedBytes = Math.floor((b64.length * 3) / 4);
  if (estimatedBytes > MAX_UPLOAD_BYTES) {
    return { ok: false, error: "Attachment exceeds the 5 MB security upload limit." };
  }
  return { ok: true };
}

const _rateBuckets = new Map();
function checkRateLimit(bucketKey, defaultLimit = 30) {
  const limit = Math.max(
    1,
    parseInt(process.env[`VANI_RATE_${bucketKey.toUpperCase()}`] || String(defaultLimit), 10) ||
      defaultLimit
  );
  const now = Date.now();
  const windowMs = 60 * 1000;
  let arr = _rateBuckets.get(bucketKey) || [];
  arr = arr.filter((ts) => now - ts < windowMs);
  if (arr.length >= limit) {
    const oldest = arr[0];
    const retryAfter = Math.max(1, Math.ceil((windowMs - (now - oldest)) / 1000));
    _rateBuckets.set(bucketKey, arr);
    return { ok: false, retryAfter };
  }
  arr.push(now);
  _rateBuckets.set(bucketKey, arr);
  return { ok: true, retryAfter: 0 };
}

function sendSafeError(res, status, err, fallbackMessage = "Request could not be completed") {
  const isDev = process.env.NODE_ENV === "development";
  const rawMsg = err && err.message ? redactSecrets(String(err.message)) : "";
  if (rawMsg) console.error("[SafeError]", rawMsg);
  const clientMsg = isDev && rawMsg ? rawMsg : fallbackMessage;
  return sendJson(res, status, { ok: false, error: clientMsg });
}

const _activeSessionTokens = new Set();
const _activeMemoryTokens = new Map(); // memToken -> { sessionToken, expiresAt }

function getMemoryTokenTtlMs() {
  return Math.max(50, parseInt(process.env.VANI_MEMORY_TOKEN_TTL_MS || String(5 * 60 * 1000), 10) || 5 * 60 * 1000);
}

function getSessionTokenFromReq(req) {
  return String(req?.headers?.["x-vani-token"] || "").trim();
}

function issueSessionToken() {
  const token = crypto.randomBytes(32).toString("hex");
  _activeSessionTokens.add(token);
  return token;
}

function issueMemoryToken(sessionToken) {
  const memToken = crypto.randomBytes(32).toString("hex");
  const ttlMs = getMemoryTokenTtlMs();
  _activeMemoryTokens.set(memToken, {
    sessionToken,
    expiresAt: Date.now() + ttlMs,
  });
  return { memoryToken: memToken, expiresInSeconds: Math.max(1, Math.round(ttlMs / 1000)) };
}

function constantTimeMatch(a, b) {
  if (!a || !b) return false;
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

function isValidSessionToken(req) {
  const raw = getSessionTokenFromReq(req);
  if (!raw) return false;
  for (const active of _activeSessionTokens) {
    if (constantTimeMatch(raw, active)) return true;
  }
  return false;
}

function isValidMemoryToken(req) {
  if (!isValidSessionToken(req)) return false;
  const rawMem = String(req?.headers?.["x-vani-memory-token"] || "").trim();
  const rawSess = getSessionTokenFromReq(req);
  if (!rawMem || !rawSess) return false;
  const now = Date.now();
  for (const [tok, entry] of _activeMemoryTokens.entries()) {
    if (now >= entry.expiresAt) {
      _activeMemoryTokens.delete(tok);
      continue;
    }
    if (constantTimeMatch(rawMem, tok) && constantTimeMatch(rawSess, entry.sessionToken)) {
      return true;
    }
  }
  return false;
}

function revokeMemoryToken(req) {
  const rawMem = String(req?.headers?.["x-vani-memory-token"] || "").trim();
  if (rawMem) _activeMemoryTokens.delete(rawMem);
}

function revokeMemoryTokensForSession(sessionToken) {
  if (!sessionToken) return;
  for (const [tok, entry] of _activeMemoryTokens.entries()) {
    if (constantTimeMatch(sessionToken, entry.sessionToken)) {
      _activeMemoryTokens.delete(tok);
    }
  }
}

function revokeSessionToken(req) {
  const raw = getSessionTokenFromReq(req);
  if (raw) {
    _activeSessionTokens.delete(raw);
    revokeMemoryTokensForSession(raw);
  }
}

function revokeAllSessions() {
  _activeSessionTokens.clear();
  _activeMemoryTokens.clear();
}

function isValidLocalHostHeader(req) {
  const hostHeader = String(req?.headers?.host || "").trim().toLowerCase();
  if (!hostHeader) return false;
  const activePort = req?.socket?.localPort || PORT;
  const allowedHosts = new Set([
    `127.0.0.1:${activePort}`,
    `localhost:${activePort}`,
    `127.0.0.1:${PORT}`,
    `localhost:${PORT}`,
    "127.0.0.1",
    "localhost",
  ]);
  return allowedHosts.has(hostHeader);
}

function isValidLocalOrigin(req) {
  const secFetch = String(req?.headers?.["sec-fetch-site"] || "").trim().toLowerCase();
  if (secFetch === "cross-site") return false;

  const originHeader = req?.headers?.origin;
  if (!originHeader) return true;
  const norm = String(originHeader).trim().toLowerCase();
  const activePort = req?.socket?.localPort || PORT;
  const allowedOrigins = new Set([
    `http://127.0.0.1:${activePort}`,
    `http://localhost:${activePort}`,
    `http://127.0.0.1:${PORT}`,
    `http://localhost:${PORT}`,
    "http://127.0.0.1",
    "http://localhost",
  ]);
  return allowedOrigins.has(norm);
}

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".svg": "image/svg+xml",
  ".bin": "application/octet-stream",
  ".wasm": "application/wasm",
};

let _lastPingMs = null;
let _pingTimer = null;
let _pingInFlight = false;

function measureTcpPing(host, port = 443, timeoutMs = 2000) {
  return new Promise((resolve) => {
    const start = process.hrtime.bigint();
    const sock = net.createConnection({ host, port });
    let settled = false;
    const finish = (ms) => {
      if (settled) return;
      settled = true;
      sock.destroy();
      resolve(ms);
    };
    sock.setTimeout(timeoutMs, () => finish(null));
    sock.on("connect", () => {
      const elapsed = Number(process.hrtime.bigint() - start) / 1e6;
      finish(Math.max(1, Math.round(elapsed)));
    });
    sock.on("error", () => finish(null));
  });
}

/** Run an async operation with a clean bounded timeout (clearing the timer on settle). */
function runWithTimeout(promise, ms, message) {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

/** Synthesize inline reply audio with a bounded ceiling so slow TTS falls back cleanly without blocking text delivery. */
async function synthesizeInlineSpeech(text, timeoutMs = 20000, options = {}) {
  return runWithTimeout(
    voice.synthesizeSpeech(text, options),
    timeoutMs,
    `Inline TTS exceeded ${timeoutMs}ms`
  ).catch((err) => {
    console.warn("[Server Inline TTS fallback]", err.message);
    return { buffer: null, mime: null, engine: voice.getActiveVoiceEngine() };
  });
}

/** Synthesize only the first sentence inline (~1-2s latency) with prosody mapping, returning remaining sentences & tones for parallel client pre-fetch. */
async function prepareFirstSentenceVoice(replyText, shouldSpeak, mood = "partner") {
  let audioBase64 = null;
  let audioMime = null;
  let audioFallback = false;
  let engine = voice.getActiveVoiceEngine();
  let remainingSentences = [];
  let remainingSentenceTones = [];

  if (!shouldSpeak || !replyText) {
    return { audioBase64, audioMime, audioFallback, engine, remainingSentences, remainingSentenceTones };
  }

  const items = typeof voice.splitSentencesWithProsody === "function"
    ? voice.splitSentencesWithProsody(replyText, mood)
    : (typeof voice.splitSentencesForSpeech === "function"
      ? voice.splitSentencesForSpeech(replyText).map((t) => ({ text: t, tone: "" }))
      : [{ text: replyText, tone: "" }]);

  const firstItem = items[0] || { text: "", tone: "" };
  const restItems = items.slice(1);
  remainingSentences = restItems.map((it) => it.text);
  remainingSentenceTones = restItems.map((it) => it.tone || "");

  if (firstItem.text) {
    const tts = await synthesizeInlineSpeech(firstItem.text, 14000, {
      mood,
      tone: firstItem.tone,
    });
    engine = tts.engine;
    audioFallback = !tts.buffer;
    if (tts.buffer) {
      audioBase64 = tts.buffer.toString("base64");
      audioMime = tts.mime;
    } else {
      remainingSentences = [];
      remainingSentenceTones = [];
    }
  }
  return {
    audioBase64,
    audioMime,
    audioFallback,
    engine,
    remainingSentences,
    remainingSentenceTones,
  };
}

async function updatePingOnce() {
  if (_pingInFlight) return _lastPingMs;
  _pingInFlight = true;
  try {
    const hosts = [];
    const supaUrl = (process.env.SUPABASE_URL || "").trim();
    if (supaUrl) {
      try {
        const u = new URL(supaUrl);
        if (u.hostname) hosts.push(u.hostname);
      } catch {}
    }
    hosts.push("generativelanguage.googleapis.com");
    for (const h of hosts) {
      const ms = await measureTcpPing(h, 443, 2000);
      if (ms !== null) {
        _lastPingMs = ms;
        return ms;
      }
    }
    _lastPingMs = null;
    return null;
  } finally {
    _pingInFlight = false;
  }
}

function startPingMonitor() {
  updatePingOnce();
  _pingTimer = setInterval(updatePingOnce, 1500);
  if (_pingTimer.unref) _pingTimer.unref();
}

function sendJson(res, status, data, extraHeaders = {}) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    ...SECURITY_HEADERS,
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    ...extraHeaders,
  });
  res.end(payload);
}

function readJsonBody(req, maxBytes = 15 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on("data", (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

function serveStaticFile(res, filePath, req = null) {
  const normalized = path.normalize(filePath);
  if (!fs.existsSync(normalized) || fs.statSync(normalized).isDirectory()) {
    res.writeHead(404, { ...SECURITY_HEADERS, "Content-Type": "text/plain" });
    res.end("Not Found");
    return;
  }
  const stat = fs.statSync(normalized);
  const ext = path.extname(normalized).toLowerCase();
  const mime = MIME_TYPES[ext] || "application/octet-stream";

  const range = req?.headers?.range;
  const noStore = [".html", ".js", ".css"].includes(ext)
    ? "no-store, no-cache, must-revalidate"
    : "public, max-age=3600";

  if (range && stat.size > 0) {
    const parts = range.replace(/bytes=/, "").split("-");
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    if (!Number.isNaN(start) && start >= 0 && start < stat.size) {
      const safeEnd = Math.min(end, stat.size - 1);
      res.writeHead(206, {
        ...SECURITY_HEADERS,
        "Content-Range": `bytes ${start}-${safeEnd}/${stat.size}`,
        "Accept-Ranges": "bytes",
        "Content-Length": safeEnd - start + 1,
        "Content-Type": mime,
        "Cache-Control": noStore,
      });
      fs.createReadStream(normalized, { start, end: safeEnd }).pipe(res);
      return;
    }
  }

  res.writeHead(200, {
    ...SECURITY_HEADERS,
    "Content-Type": mime,
    "Content-Length": stat.size,
    "Accept-Ranges": "bytes",
    "Cache-Control": noStore,
  });
  fs.createReadStream(normalized).pipe(res);
}

async function handleRequest(req, res) {
  if (!isValidLocalHostHeader(req)) {
    return sendJson(res, 403, { error: "Forbidden: invalid Host header" });
  }

  const urlObj = new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`);
  const pathname = decodeURIComponent(urlObj.pathname);

  if (pathname.startsWith("/api/")) {
    if (!isValidLocalOrigin(req)) {
      return sendJson(res, 403, { error: "Forbidden: cross-site Origin blocked" });
    }

    // Lightweight zero-DB ping endpoint for accurate client RTT measurement
    if (pathname === "/api/ping" && req.method === "GET") {
      return sendJson(
        res,
        200,
        { ok: true, ts: Date.now() },
        { "Cache-Control": "no-store" }
      );
    }

    if (pathname.startsWith("/api/auth/")) {
      const authRate = checkRateLimit("auth", 30);
      if (!authRate.ok) {
        return sendJson(
          res,
          429,
          { ok: false, error: "Too many auth requests. Please wait a moment." },
          { "Retry-After": String(authRate.retryAfter) }
        );
      }
    }

    // Public pre-unlock auth routes
    if (pathname === "/api/auth/config" && req.method === "GET") {
      return sendJson(res, 200, {
        ok: true,
        googleClientId: String(process.env.GOOGLE_CLIENT_ID || "").trim(),
        emailAuthEnabled: true,
      });
    }

    if (pathname === "/api/auth/google" && req.method === "POST") {
      try {
        const expectedClientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
        if (!expectedClientId) {
          return sendJson(res, 400, {
            ok: false,
            error: "GOOGLE_CLIENT_ID is not configured in .env yet.",
          });
        }
        const body = await readJsonBody(req);
        const idToken = String(body?.credential || body?.idToken || "").trim();
        if (!idToken) {
          return sendJson(res, 400, { ok: false, error: "Missing Google credential token." });
        }
        const verifyRes = await fetch(
          `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
          { signal: AbortSignal.timeout(10000) }
        );
        const payload = await verifyRes.json().catch(() => ({}));
        if (
          !verifyRes.ok ||
          !payload ||
          payload.aud !== expectedClientId ||
          String(payload.email_verified) !== "true" ||
          !payload.email
        ) {
          return sendJson(res, 401, { ok: false, error: "Google token verification failed." });
        }
        const status = auth.getAuthStatus();
        const email = String(payload.email).trim().toLowerCase();
        if (status.configured && !status.hasRecoveryEmail) {
          auth.updateRecoveryContacts?.({ recoveryEmail: email });
        }
        const token = issueSessionToken();
        return sendJson(res, 200, {
          ok: true,
          token,
          user: {
            email,
            name: String(payload.name || email.split("@")[0] || "User").trim(),
            avatar_url: String(payload.picture || "").trim(),
          },
          status: auth.getAuthStatus(),
        });
      } catch (err) {
        return sendJson(res, 401, { ok: false, error: redactSecrets(err.message || "Google authentication failed.") });
      }
    }

    if (pathname === "/api/auth/status" && (req.method === "GET" || req.method === "POST")) {
      const unlocked = isValidSessionToken(req);
      return sendJson(res, 200, {
        ...auth.getAuthStatus(),
        unlocked,
        locked: !unlocked,
      });
    }

    if (pathname === "/api/auth/setup" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const result = auth.setupPassword(body.password, {
          recoveryEmail: body.recoveryEmail,
          securityQuestion: body.securityQuestion,
          securityAnswer: body.securityAnswer,
        });
        if (!result.ok) {
          return sendJson(res, 400, { ok: false, error: result.error });
        }
        const token = issueSessionToken();
        return sendJson(res, 200, {
          ok: true,
          token,
          recoveryCode: result.recoveryCode,
          status: result.status,
        });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (pathname === "/api/auth/login" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const result = auth.verifyPassword(body.password);
        if (!result.ok) {
          const status = result.lockedOut ? 429 : result.notConfigured ? 400 : 401;
          const headers = result.retryAfterSeconds
            ? { "Retry-After": String(result.retryAfterSeconds) }
            : {};
          return sendJson(res, status, result, headers);
        }
        const token = issueSessionToken();
        return sendJson(res, 200, {
          ok: true,
          token,
          status: auth.getAuthStatus(),
        });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (pathname === "/api/auth/recover" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const result = auth.recoverWithProof({
          recoveryCode: body.recoveryCode,
          securityAnswer: body.securityAnswer,
          newPassword: body.newPassword,
        });
        if (!result.ok) {
          const status = result.lockedOut ? 429 : 401;
          const headers = result.retryAfterSeconds
            ? { "Retry-After": String(result.retryAfterSeconds) }
            : {};
          return sendJson(res, status, result, headers);
        }
        revokeAllSessions();
        const token = issueSessionToken();
        return sendJson(res, 200, {
          ok: true,
          token,
          recoveryCode: result.recoveryCode,
          status: result.status,
        });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (pathname === "/api/auth/otp/request" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const result = await auth.requestPasswordResetOtp(body.channel);
        if (!result.ok) {
          const status = result.lockedOut || result.cooldownActive ? 429 : 400;
          const headers = result.retryAfterSeconds
            ? { "Retry-After": String(result.retryAfterSeconds) }
            : {};
          return sendJson(res, status, result, headers);
        }
        return sendJson(res, 200, result);
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (pathname === "/api/auth/otp/verify" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const result = auth.verifyOtpAndResetPassword({
          code: body.code,
          newPassword: body.newPassword,
        });
        if (!result.ok) {
          const status = result.lockedOut ? 429 : 401;
          const headers = result.retryAfterSeconds
            ? { "Retry-After": String(result.retryAfterSeconds) }
            : {};
          return sendJson(res, status, result, headers);
        }
        revokeAllSessions();
        const token = issueSessionToken();
        return sendJson(res, 200, {
          ok: true,
          token,
          recoveryCode: result.recoveryCode,
          status: result.status,
        });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (pathname === "/api/auth/face-login" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const result = auth.verifyFaceDescriptor(body.descriptor);
        if (!result.ok) {
          const status = result.lockedOut
            ? 429
            : result.notConfigured || result.notEnrolled
              ? 400
              : 401;
          const headers = result.retryAfterSeconds
            ? { "Retry-After": String(result.retryAfterSeconds) }
            : {};
          return sendJson(res, status, result, headers);
        }
        const token = issueSessionToken();
        return sendJson(res, 200, {
          ok: true,
          token,
          distance: result.distance,
          status: auth.getAuthStatus(),
        });
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    // All remaining /api/* routes require an active authenticated session token
    if (!isValidSessionToken(req)) {
      return sendJson(res, 403, { error: "Forbidden: valid X-Vani-Token required" });
    }

    if (pathname === "/api/auth/logout" && req.method === "POST") {
      revokeSessionToken(req);
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === "/api/auth/change-password" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const result = auth.changePassword(body.oldPassword, body.newPassword);
        if (!result.ok) {
          const status = result.lockedOut ? 429 : 400;
          const headers = result.retryAfterSeconds
            ? { "Retry-After": String(result.retryAfterSeconds) }
            : {};
          return sendJson(res, status, result, headers);
        }
        return sendJson(res, 200, result);
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (pathname === "/api/auth/regenerate-recovery" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const result = auth.regenerateRecoveryCode(body.currentPassword, {
          securityQuestion: body.securityQuestion,
          securityAnswer: body.securityAnswer,
        });
        if (!result.ok) {
          const status = result.lockedOut ? 429 : 401;
          const headers = result.retryAfterSeconds
            ? { "Retry-After": String(result.retryAfterSeconds) }
            : {};
          return sendJson(res, status, result, headers);
        }
        return sendJson(res, 200, result);
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (pathname === "/api/auth/security-question" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const result = auth.updateSecurityQuestion(
          body.currentPassword,
          body.securityQuestion,
          body.securityAnswer
        );
        if (!result.ok) {
          const status = result.lockedOut ? 429 : 400;
          return sendJson(res, status, result);
        }
        return sendJson(res, 200, result);
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (pathname === "/api/auth/face-enroll" && req.method === "POST") {
      try {
        const body = await readJsonBody(req);
        const result = auth.enrollFaceDescriptor(body.currentPassword, body.descriptor);
        if (!result.ok) {
          const status = result.lockedOut ? 429 : result.badPassword ? 401 : 400;
          const headers = result.retryAfterSeconds
            ? { "Retry-After": String(result.retryAfterSeconds) }
            : {};
          return sendJson(res, status, result, headers);
        }
        return sendJson(res, 200, result);
      } catch (err) {
        return sendJson(res, 400, { ok: false, error: err.message });
      }
    }

    if (pathname === "/api/auth/face-enroll" && req.method === "DELETE") {
      const result = auth.removeFaceDescriptor();
      return sendJson(res, result.ok ? 200 : 400, result);
    }
  }

  if (pathname === "/api/status" && req.method === "GET") {
    const bat = await tools.getBatteryInfo(false);
    return sendJson(res, 200, {
      ok: true,
      pingMs: _lastPingMs,
      battery: bat,
      cloudConnected: memory.isConnected,
      voiceEngine: voice.getActiveVoiceEngine(),
      muted: voice.isMuted(),
      mood: brain.mood,
      model: brain.currentModel,
      spendStatus: brain.getSpendStatus(),
      activeTimer: tools.getActiveTimerStatus(),
      timerAlerts: tools.popPendingTimerAlerts(),
      toolLogs: tools.getRecentToolLogs(),
    });
  }

  if (pathname === "/api/history" && req.method === "GET") {
    const rawMood = urlObj.searchParams.get("mood");
    const filterMood = rawMood === "study" || rawMood === "partner" ? rawMood : null;
    const convs = await memory.getRecentConversations(24, filterMood);
    const items = (convs || []).map((c) => ({
      role: c.role,
      content: c.content,
      mood: filterMood || (c.session_id === "partner_session" ? "partner" : "study"),
      time: memory.formatLocalTimestamp(c.created_at),
      createdAt: c.created_at || null,
    }));
    const lastUser = [...items].reverse().find((c) => c.role === "user") || null;
    return sendJson(res, 200, {
      items,
      mood: filterMood || brain.mood,
      lastUserMessage: lastUser ? lastUser.content : "",
    });
  }

  if (pathname === "/api/chat" && req.method === "POST") {
    const rl = checkRateLimit("chat", 30);
    if (!rl.ok) {
      return sendJson(
        res,
        429,
        { ok: false, error: "Chat rate limit exceeded. Slow down slightly, jaan." },
        { "Retry-After": String(rl.retryAfter) }
      );
    }
    try {
      const body = await readJsonBody(req);
      if (body.mood) {
        brain.setMood(body.mood);
      }
      const userText = String(body.text || "").trim();
      const attachment = body.attachment || null;
      const attCheck = validateAttachmentPayload(attachment);
      if (!attCheck.ok) {
        return sendJson(res, 400, { error: attCheck.error });
      }
      const shouldSpeak = body.speak !== false && !voice.isMuted();
      if (!userText && !attachment) {
        return sendJson(res, 400, { error: "Empty message" });
      }
      const prompt = userText || `Please review this attached file: ${attachment?.name || "file"}`;
      const reply = await runWithTimeout(
        brain.ask(prompt, attachment),
        32000,
        "AI response timed out after 32s"
      ).catch((err) => {
        console.warn("[Server /api/chat recovery]", err.message);
        return "Jaan, the connection took a little longer than usual. Please send that once more!";
      });
      const ttsSource = brain._lastVoiceTtsSource || reply;
      brain._lastVoiceTtsSource = null;
      const vData = await prepareFirstSentenceVoice(ttsSource, shouldSpeak, brain.mood);
      return sendJson(res, 200, {
        reply,
        audioBase64: vData.audioBase64,
        audioMime: vData.audioMime,
        audioFallback: vData.audioFallback,
        remainingSentences: vData.remainingSentences,
        remainingSentenceTones: vData.remainingSentenceTones,
        voiceEngine: vData.engine,
        model: brain.currentModel,
        mood: brain.mood,
      });
    } catch (err) {
      return sendSafeError(res, 500, err, "Unable to process chat request right now.");
    }
  }

  if (pathname === "/api/voice-chat" && req.method === "POST") {
    const rl = checkRateLimit("chat", 30);
    if (!rl.ok) {
      return sendJson(
        res,
        429,
        { ok: false, error: "Voice rate limit exceeded. Slow down slightly, jaan." },
        { "Retry-After": String(rl.retryAfter) }
      );
    }
    try {
      const body = await readJsonBody(req);
      if (body.mood) {
        brain.setMood(body.mood);
      }
      const audioBase64 = String(body.audioBase64 || "").trim();
      const mimeType = String(body.mimeType || "audio/webm").split(";")[0].trim();
      const shouldSpeak = body.speak !== false && !voice.isMuted();
      if (!audioBase64) {
        return sendJson(res, 400, { error: "Missing audio" });
      }
      const resData = await runWithTimeout(
        brain.askAudio(audioBase64, mimeType),
        24000,
        "Voice request timed out after 24s"
      ).catch((err) => {
        console.warn("[Server /api/voice-chat recovery]", err.message);
        return {
          silence: true,
          timedOut: true,
          heard: "",
          reply: "",
        };
      });
      if (resData.silence) {
        return sendJson(res, 200, { silence: true, timedOut: Boolean(resData.timedOut) });
      }
      const ttsSource = resData.ttsText || brain._lastVoiceTtsSource || resData.reply;
      brain._lastVoiceTtsSource = null;
      const vData = await prepareFirstSentenceVoice(ttsSource, shouldSpeak, brain.mood);
      return sendJson(res, 200, {
        silence: false,
        heard: resData.heard,
        reply: resData.reply,
        audioBase64: vData.audioBase64,
        audioMime: vData.audioMime,
        audioFallback: vData.audioFallback,
        remainingSentences: vData.remainingSentences,
        remainingSentenceTones: vData.remainingSentenceTones,
        voiceEngine: vData.engine,
        model: brain.currentModel,
      });
    } catch (err) {
      return sendSafeError(res, 500, err, "Unable to process voice request right now.");
    }
  }

  if ((pathname === "/api/speak" || pathname === "/api/tts") && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const text = String(body.text || "").trim();
      if (!text || voice.isMuted()) {
        res.writeHead(204, SECURITY_HEADERS);
        return res.end();
      }
      const tts = await voice.synthesizeSpeech(text, {
        tone: body.tone ? String(body.tone).trim() : "",
        mood: body.mood ? String(body.mood).trim() : brain.mood,
      });
      if (!tts.buffer) {
        return sendJson(res, 200, { fallback: true, text, engine: tts.engine });
      }
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        "Content-Type": tts.mime || "audio/mpeg",
        "X-Voice-Engine": tts.engine,
        "Cache-Control": "no-store",
      });
      return res.end(tts.buffer);
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  if (pathname === "/api/voice-interrupt" && req.method === "POST") {
    try {
      const body = await readJsonBody(req);
      const outcome = brain.recordInterruptedSpokenContext({
        spokenPrefix: String(body.spokenPrefix || ""),
        mode: body.mood || brain.mood,
      });
      return sendJson(res, 200, outcome);
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (pathname === "/api/voice-toggle" && req.method === "POST") {
    const body = await readJsonBody(req);
    voice.setMuted(Boolean(body.muted));
    return sendJson(res, 200, {
      muted: voice.isMuted(),
      voiceEngine: voice.getActiveVoiceEngine(),
    });
  }

  if (pathname === "/api/mood" && req.method === "POST") {
    const body = await readJsonBody(req);
    const mood = brain.setMood(body.mood || (brain.mood === "partner" ? "study" : "partner"));
    return sendJson(res, 200, { mood });
  }

  if (pathname === "/api/quick-apps" && req.method === "GET") {
    return sendJson(res, 200, {
      ok: true,
      total: Array.isArray(tools.QUICK_APPS) ? tools.QUICK_APPS.length : 0,
      apps: tools.QUICK_APPS || [],
    });
  }

  if (pathname === "/api/quick-app" && req.method === "POST") {
    const rl = checkRateLimit("quickapp", 80);
    if (!rl.ok) {
      return sendJson(
        res,
        429,
        { ok: false, error: "Quick App rate limit reached. Wait a few seconds." },
        { "Retry-After": String(rl.retryAfter) }
      );
    }
    const body = await readJsonBody(req);
    const appKey = String(body.app || "").trim();
    if (appKey === "fix_spotify") {
      const msg = await tools.clearHungSpotify();
      return sendJson(res, 200, { message: msg });
    }
    if (appKey === "clear_chat") {
      brain.resetHistory();
      return sendJson(res, 200, { message: "Fresh chat started, meri jaan. Everything you told me is safe in my heart!" });
    }
    if (appKey === "test_voice") {
      const msg = "Sunona meri jaan, meri awaaz bilkul sahi chal rahi hai!";
      const tts = await voice.synthesizeSpeech(msg);
      return sendJson(res, 200, {
        message: `Voice check complete (${tts.engine}).`,
        audioBase64: tts.buffer ? tts.buffer.toString("base64") : null,
        audioMime: tts.buffer ? tts.mime : null,
        audioFallback: !tts.buffer,
        text: msg,
        voiceEngine: tts.engine,
      });
    }
    if (["all", "all_quick_apps", "open_all", "open all", "open all apps"].includes(appKey.toLowerCase())) {
      const batch = await tools.openAllQuickApps();
      const positiveMsg = batch.success
        ? brain.formatAllQuickAppsReply(batch, brain.mood)
        : batch.message;
      return sendJson(res, batch.success ? 200 : 500, {
        ok: batch.success,
        success: batch.success,
        app: "all_quick_apps",
        total: batch.total,
        opened: batch.opened,
        openedIds: batch.openedIds,
        skipped: batch.skipped,
        launched: batch.success,
        message: positiveMsg,
      });
    }
    const details = await tools.openAppDetailed(appKey);
    const statusCode = details.ok ? 200 : details.app === "blocked" ? 403 : 500;
    return sendJson(res, statusCode, {
      ok: details.ok,
      app: details.app,
      launchUrl: details.url || null,
      launched: details.ok,
      message: details.message,
      error: details.error || null,
    });
  }

  if (pathname === "/api/memories/unlock" && req.method === "POST") {
    const memRate = checkRateLimit("auth", 30);
    if (!memRate.ok) {
      return sendJson(
        res,
        429,
        { ok: false, error: "Too many unlock attempts. Please wait a moment." },
        { "Retry-After": String(memRate.retryAfter) }
      );
    }
    try {
      const body = await readJsonBody(req);
      let result;
      if (body.descriptor !== undefined && body.descriptor !== null) {
        result = auth.verifyFaceDescriptor(body.descriptor);
      } else {
        result = auth.verifyPassword(body.password);
      }
      if (!result.ok) {
        const status = result.lockedOut ? 429 : result.notConfigured || result.notEnrolled ? 400 : 401;
        const headers = result.retryAfterSeconds ? { "Retry-After": String(result.retryAfterSeconds) } : {};
        return sendJson(res, status, { ...result, memoryLocked: true }, headers);
      }
      const { memoryToken, expiresInSeconds } = issueMemoryToken(getSessionTokenFromReq(req));
      return sendJson(res, 200, {
        ok: true,
        memoryToken,
        expiresInSeconds,
        status: auth.getAuthStatus(),
      });
    } catch (err) {
      return sendJson(res, 400, { ok: false, error: err.message });
    }
  }

  if (pathname === "/api/memories/lock" && req.method === "POST") {
    revokeMemoryToken(req);
    return sendJson(res, 200, { ok: true, locked: true });
  }

  if (pathname === "/api/memories" || pathname === "/api/memories/backup") {
    if (!isValidMemoryToken(req)) {
      return sendJson(res, 403, {
        ok: false,
        memoryLocked: true,
        error: "Forbidden: valid X-Vani-Memory-Token required to access private memories.",
      });
    }
  }

  if (pathname === "/api/memories" && req.method === "GET") {
    const [shortParagraph, longParagraph, notes] = await Promise.all([
      memory.getShortTermParagraph(10),
      memory.getLongTermParagraph(40),
      memory.getLongTermMemory(30),
    ]);
    return sendJson(res, 200, {
      shortParagraph,
      longParagraph,
      notes: (notes || []).map((n) => ({ id: n.id, content: n.content })),
    });
  }

  if (pathname === "/api/memories" && req.method === "POST") {
    const body = await readJsonBody(req);
    const content = String(body.content || "").trim();
    if (!content) return sendJson(res, 400, { error: "Content required" });
    const msg = await memory.saveMemory("about_user", `note_${Date.now()}`, content, 4, "laptop");
    brain.invalidateMemoryCache();
    return sendJson(res, 200, { message: msg });
  }

  if (pathname === "/api/memories" && req.method === "DELETE") {
    const id = urlObj.searchParams.get("id");
    const ok = await memory.deleteMemory(id);
    brain.invalidateMemoryCache();
    return sendJson(res, 200, { ok });
  }

  if (pathname === "/api/memories/backup" && req.method === "GET") {
    try {
      const backup = await memory.exportBackup();
      const stamp = new Date().toISOString().slice(0, 10);
      const payload = JSON.stringify(backup, null, 2);
      res.writeHead(200, {
        ...SECURITY_HEADERS,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="vani-memory-backup-${stamp}.json"`,
        "Cache-Control": "no-store",
      });
      return res.end(payload);
    } catch (err) {
      return sendSafeError(res, 500, err, "Could not export memory backup.");
    }
  }

  // Block hidden dotfiles (.env, .git, etc.) and auth/config files before static serving
  const rawSegments = pathname.split("/").filter(Boolean);
  const lowerPath = pathname.toLowerCase();
  if (
    rawSegments.some((s) => s.startsWith(".")) ||
    lowerPath.includes("auth.json") ||
    lowerPath.endsWith(".env") ||
    lowerPath.includes(".env.") ||
    lowerPath.includes("supabase_rls.sql")
  ) {
    res.writeHead(403, SECURITY_HEADERS);
    return res.end("Forbidden");
  }

  // Static routes
  if (pathname === "/vani_icon.ico") {
    return serveStaticFile(res, path.join(BASE_DIR, "vani_icon.ico"), req);
  }
  if (pathname.startsWith("/assets/")) {
    const rel = pathname.slice("/assets/".length);
    const target = path.resolve(ASSETS_DIR, rel);
    if (target !== ASSETS_DIR && !target.startsWith(ASSETS_DIR + path.sep)) {
      res.writeHead(403, SECURITY_HEADERS);
      return res.end("Forbidden");
    }
    return serveStaticFile(res, target, req);
  }

  const relFront = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const frontTarget = path.resolve(FRONTEND_DIR, relFront);
  if (frontTarget !== FRONTEND_DIR && !frontTarget.startsWith(FRONTEND_DIR + path.sep)) {
    res.writeHead(403, SECURITY_HEADERS);
    return res.end("Forbidden");
  }
  return serveStaticFile(res, frontTarget, req);
}

function startServer(port = PORT) {
  startPingMonitor();
  const server = http.createServer((req, res) => {
    handleRequest(req, res).catch((err) => {
      sendSafeError(res, 500, err, "Internal Server Error");
    });
  });
  server.on("error", (err) => {
    if (err.code === "EADDRINUSE") {
      console.log(`Vani AI server is already running on http://127.0.0.1:${port}`);
      process.exit(0);
    }
    throw err;
  });
  server.listen(port, "127.0.0.1", () => {
    console.log(`\n=============================================================`);
    console.log(`  Vani AI Desktop Server running at http://127.0.0.1:${port}`);
    console.log(`  Voice Engine: ${voice.getActiveVoiceEngine()}`);
    console.log(`  Cloud Memory: ${memory.isConnected ? "Supabase Connected" : "Local Mode"}`);
    console.log(`=============================================================\n`);
  });
  return server;
}

if (require.main === module) {
  startServer(PORT);
}

module.exports = { startServer, handleRequest, updatePingOnce };
