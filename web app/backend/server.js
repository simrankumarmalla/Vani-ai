const fs = require("fs");
const path = require("path");
const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");

const { BACKEND_DIR, redactSecrets } = require("./env");
const auth = require("./auth");
const brain = require("./brain");
const memory = require("./memory");
const voice = require("./voice");

function resolveAllowedOrigins() {
  const raw = String(process.env.ALLOWED_ORIGIN || "").trim();
  if (!raw) {
    return [
      "http://127.0.0.1:3000",
      "http://localhost:3000",
      "http://127.0.0.1:5173",
      "http://localhost:5173",
    ];
  }
  return raw
    .split(",")
    .map((s) => s.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

async function synthesizeFirstSentence(ttsText, shouldSpeak, mood = "partner") {
  let audioBase64 = null;
  let audioMime = null;
  let audioFallback = false;
  let engine = voice.getActiveVoiceEngine();
  let remainingSentences = [];
  let remainingSentenceTones = [];

  if (!shouldSpeak || !ttsText) {
    return { audioBase64, audioMime, audioFallback, engine, remainingSentences, remainingSentenceTones };
  }

  const items = voice.splitSentencesWithProsody(ttsText, mood);
  const first = items[0] || { text: "", tone: "" };
  const rest = items.slice(1);
  remainingSentences = rest.map((r) => r.text);
  remainingSentenceTones = rest.map((r) => r.tone || "");

  if (first.text) {
    const tts = await voice.synthesizeSpeech(first.text, { mood, tone: first.tone });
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
  return { audioBase64, audioMime, audioFallback, engine, remainingSentences, remainingSentenceTones };
}

let _customResetEmailSender = null;

function setResetEmailSenderForTest(fn) {
  _customResetEmailSender = typeof fn === "function" ? fn : null;
}

async function sendPasswordResetOtpEmail(email, code) {
  if (_customResetEmailSender) {
    await _customResetEmailSender({ email, code });
    return { delivered: true, channel: "test" };
  }

  const brevoKey = String(process.env.BREVO_API_KEY || "").trim();
  const senderEmail = String(process.env.BREVO_SENDER_EMAIL || "no-reply@vani.ai").trim();
  if (brevoKey) {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": brevoKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sender: { name: "VANI", email: senderEmail },
        to: [{ email }],
        subject: "Your VANI Password Reset Code",
        textContent: `Your 6-digit VANI password reset verification code is: ${code}. It expires in 10 minutes.`,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      throw new Error(`Email provider rejected request (HTTP ${res.status}).`);
    }
    return { delivered: true, channel: "brevo" };
  }

  const webhookUrl = String(process.env.SMTP_WEBHOOK_URL || "").trim();
  if (webhookUrl) {
    const res = await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        code,
        subject: "Your VANI Password Reset Code",
        text: `Your 6-digit VANI password reset verification code is: ${code}. It expires in 10 minutes.`,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      throw new Error(`SMTP webhook rejected request (HTTP ${res.status}).`);
    }
    return { delivered: true, channel: "webhook" };
  }

  if (process.env.NODE_ENV !== "production") {
    console.log(`[Vani Auth Dev] 6-digit reset OTP for ${email}: ${code}`);
  }
  return { delivered: false, channel: "console" };
}

const MAX_UPLOAD_BYTES = 15 * 1024 * 1024;
const ALLOWED_UPLOAD_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".webp", ".gif",
  ".pdf", ".txt", ".md", ".csv", ".json", ".doc", ".docx",
]);
const ALLOWED_IMAGE_MIMES = new Set(["image/png", "image/jpeg", "image/jpg", "image/webp", "image/gif"]);
const ALLOWED_DOC_MIMES = new Set([
  "application/pdf",
  "text/plain",
  "text/markdown",
  "text/x-markdown",
  "text/csv",
  "application/csv",
  "application/json",
  "text/json",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/octet-stream",
]);

function attachmentValidationError(msg) {
  const err = new Error(msg);
  err.status = 400;
  return err;
}

function validateAttachmentPayload(attachment) {
  if (!attachment) return null;
  if (typeof attachment !== "object" || Array.isArray(attachment)) {
    throw attachmentValidationError("Invalid attachment payload.");
  }
  const name = String(attachment.name || "attachment").trim().slice(0, 120);
  const ext = path.extname(name).toLowerCase();
  const mime = String(attachment.mime || attachment.mimeType || "").trim().toLowerCase();
  const dataBase64 = String(attachment.dataBase64 || "").trim();
  if (!dataBase64) throw attachmentValidationError("Attachment payload is empty.");

  if (
    /\.(svg|html?|js|mjs|cjs|exe|bat|cmd|ps1|sh|msi|dll|vbs)$/i.test(name) ||
    mime.includes("svg") ||
    mime.includes("html") ||
    mime.includes("javascript")
  ) {
    throw attachmentValidationError("Executable or SVG/HTML script files are not allowed.");
  }

  const cleanB64 = dataBase64.includes(",") ? dataBase64.split(",").pop() : dataBase64;
  const approxBytes = Buffer.byteLength(cleanB64, "base64");
  if (approxBytes > MAX_UPLOAD_BYTES) {
    throw attachmentValidationError("File exceeds the 15 MB upload limit.");
  }

  const buf = Buffer.from(cleanB64.slice(0, 64), "base64");
  const headText = buf.toString("utf8").trimStart().toLowerCase();
  if (headText.startsWith("<svg") || headText.startsWith("<!doctype html") || headText.startsWith("<html") || headText.startsWith("<script")) {
    throw attachmentValidationError("HTML or SVG script payloads are not allowed.");
  }

  if (mime.startsWith("image/") || [".png", ".jpg", ".jpeg", ".webp", ".gif"].includes(ext)) {
    if (mime && !ALLOWED_IMAGE_MIMES.has(mime)) {
      throw attachmentValidationError("Only PNG, JPG, JPEG, WEBP, and GIF images are allowed.");
    }
    const isPng = buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const isJpeg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    const isWebp = buf.length >= 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP";
    const isGif = buf.length >= 6 && (buf.toString("ascii", 0, 6) === "GIF87a" || buf.toString("ascii", 0, 6) === "GIF89a");
    if (!isPng && !isJpeg && !isWebp && !isGif) {
      throw attachmentValidationError("Uploaded image content does not match a valid PNG, JPEG, WEBP, or GIF file.");
    }
    return { name, mime: mime || "image/png", dataBase64: cleanB64, sizeBytes: approxBytes };
  }

  if (!ALLOWED_UPLOAD_EXTENSIONS.has(ext) && !ALLOWED_DOC_MIMES.has(mime)) {
    throw attachmentValidationError("Unsupported file type. Allowed formats: PNG, JPG, WEBP, GIF, PDF, TXT, MD, CSV, JSON, DOCX.");
  }
  return { name, mime: mime || "application/octet-stream", dataBase64: cleanB64, sizeBytes: approxBytes };
}

function createApp() {
  if (process.env.NODE_ENV === "production") {
    const missing = ["SESSION_SECRET", "SUPABASE_URL", "SUPABASE_SERVICE_KEY"].filter(
      (k) => !String(process.env[k] || "").trim()
    );
    if (missing.length > 0) {
      console.warn(`[Vani Security Warning] Missing recommended production env vars: ${missing.join(", ")}`);
    }
  }

  const app = express();
  app.set("trust proxy", 1);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'wasm-unsafe-eval'", "https://accounts.google.com"],
          styleSrc: ["'self'", "'unsafe-inline'", "https://accounts.google.com"],
          frameSrc: ["'self'", "https://accounts.google.com"],
          imgSrc: ["'self'", "data:", "blob:", "https://*.googleusercontent.com"],
          mediaSrc: ["'self'", "blob:", "data:"],
          fontSrc: ["'self'", "data:"],
          connectSrc: ["'self'", "blob:", "data:", "https://accounts.google.com", ...resolveAllowedOrigins()],
          objectSrc: ["'none'"],
        },
      },
      crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" },
      crossOriginResourcePolicy: { policy: "cross-origin" },
    })
  );

  const allowedOrigins = resolveAllowedOrigins();
  function isAllowedOrigin(origin) {
    if (!origin) return true;
    const norm = String(origin).trim().replace(/\/+$/, "");
    if (allowedOrigins.includes("*") || allowedOrigins.includes(norm)) return true;
    if (/^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(norm)) return true;
    if (/^https:\/\/[a-z0-9.-]+\.vercel\.app$/i.test(norm)) return true;
    return false;
  }
  const corsOptions = {
    origin(origin, callback) {
      return callback(null, isAllowedOrigin(origin));
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "X-CSRF-Token", "X-Vani-Token", "X-Vani-Memory-Token"],
  };
  app.use(cors(corsOptions));
  app.options("*", cors(corsOptions));

  app.use(cookieParser());
  app.use(express.json({ limit: "25mb" }));

  app.use((req, res, next) => {
    // Block exposed dotfiles, local secrets, or schema/backup files
    if (/^\/(\.(?!well-known)|.*auth\.json|.*\.sql$|package(-lock)?\.json$)/i.test(req.path)) {
      return res.status(404).end();
    }
    if (req.path.startsWith("/api/")) {
      res.setHeader("Cache-Control", "no-store");
      if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) {
        const origin = String(req.headers.origin || "").trim();
        if (origin && !isAllowedOrigin(origin)) {
          return res.status(403).json({ ok: false, error: "Forbidden: cross-site request origin blocked." });
        }
      }
    }
    return next();
  });

  const authLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: Math.max(10, parseInt(process.env.VANI_RATE_AUTH || "40", 10) || 40),
    standardHeaders: true,
    legacyHeaders: false,
  });

  const chatLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: Math.max(10, parseInt(process.env.VANI_RATE_CHAT || "60", 10) || 60),
    standardHeaders: true,
    legacyHeaders: false,
  });

  // -------------------------------------------------------------------------
  // Public Health, Lightweight Ping & Google OAuth 2.0 Endpoints
  // -------------------------------------------------------------------------
  const recentClientErrors = [];
  const analyticsCounters = { page_view: 0, mode_switch: 0, tts_play: 0 };

  app.get("/api/ping", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ ok: true, ts: Date.now() });
  });

  app.get("/api/health", (req, res) => {
    res.json({
      ok: true,
      service: "vani-web-backend",
      cloudMemory: memory.isConnected ? "supabase" : "in-memory-fallback",
      supabaseKeyRole: memory._isPublishableKey ? "anon-key-error" : "service-role",
      voiceConfigured: voice.hasValidElevenLabsConfig(),
      voiceEngine: voice.getActiveVoiceEngine(),
      voiceLastError: voice.getLastErrorSummary(),
    });
  });

  app.post("/api/health/client-error", chatLimiter, (req, res) => {
    const name = redactSecrets(String(req.body?.name || "Error").trim().slice(0, 60));
    const message = redactSecrets(String(req.body?.message || "Unknown client error").trim().slice(0, 220));
    const source = redactSecrets(String(req.body?.source || "").trim().slice(0, 120));
    const entry = { ts: new Date().toISOString(), name, message, source };
    recentClientErrors.unshift(entry);
    if (recentClientErrors.length > 50) recentClientErrors.length = 50;
    console.warn("[Client Error Telemetry]", JSON.stringify(entry));
    return res.status(202).json({ ok: true });
  });

  app.post("/api/analytics/event", chatLimiter, (req, res) => {
    const event = String(req.body?.event || "").trim();
    if (!Object.prototype.hasOwnProperty.call(analyticsCounters, event)) {
      return res.status(400).json({ ok: false, error: "Unsupported analytics event." });
    }
    analyticsCounters[event] += 1;
    return res.status(202).json({ ok: true });
  });

  app.get("/api/admin/metrics", auth.requireAuth, auth.requireAdmin, (req, res) => {
    res.json({
      ok: true,
      uptimeSec: Math.round(process.uptime()),
      cloudMemory: memory.isConnected ? "supabase" : "in-memory-fallback",
      analytics: { ...analyticsCounters },
      recentClientErrorCount: recentClientErrors.length,
    });
  });

  async function issueUserSession(res, req, user, statusCode = 200) {
    const publicUser = {
      id: user.id,
      email: user.email,
      name: user.name,
      avatar_url: user.avatar_url || "",
      auth_provider: user.auth_provider || "email",
    };
    const cfg = await memory.getUserConfig(publicUser.id, publicUser.email).catch(() => null);
    const sessionToken = auth.signSessionToken(publicUser);
    res.cookie(auth.SESSION_COOKIE_NAME, sessionToken, auth.getSessionCookieOptions(req));
    return res.status(statusCode).json({
      ok: true,
      user: publicUser,
      onboarding_completed: Boolean(cfg?.onboarding_completed),
      token: sessionToken,
    });
  }

  app.get("/api/auth/config", (req, res) => {
    const clientId = auth.getGoogleClientId();
    res.json({
      ok: true,
      googleClientId: clientId || null,
      googleEnabled: Boolean(clientId),
      emailAuthEnabled: true,
    });
  });

  function safeAuthErrorMessage(err, fallback = "Authentication request failed.") {
    const raw = redactSecrets(err?.message || fallback);
    if (!raw || /Supabase HTTP|\{"code":|"details":|Failing row|\$2[aby]\$/i.test(raw)) {
      return fallback;
    }
    return raw;
  }

  async function handleEmailSignup(req, res) {
    try {
      const emailCheck = auth.validateEmail(req.body?.email || "");
      const password = String(req.body?.password || "");
      const name = String(req.body?.name || "").trim();
      if (!emailCheck.valid) {
        return res.status(400).json({ ok: false, error: emailCheck.error });
      }
      const passwordHash = auth.hashPassword(password);
      const user = await memory.registerEmailUser({ email: emailCheck.email, passwordHash, name });
      return await issueUserSession(res, req, user, 201);
    } catch (err) {
      console.error("[Auth Signup Error]", redactSecrets(err?.pgMessage || err?.message || err));
      const status = err.statusCode || 400;
      return res.status(status).json({
        ok: false,
        error: safeAuthErrorMessage(err, "Could not create account. Please try again."),
      });
    }
  }

  app.post("/api/auth/signup", authLimiter, handleEmailSignup);
  app.post("/api/auth/register", authLimiter, handleEmailSignup);

  app.post("/api/auth/login", authLimiter, async (req, res) => {
    try {
      const emailCheck = auth.validateEmail(req.body?.email || "");
      const password = String(req.body?.password || "");
      if (!emailCheck.valid) {
        return res.status(400).json({ ok: false, error: emailCheck.error });
      }
      if (!password) {
        return res.status(400).json({ ok: false, error: "Please enter your password." });
      }
      const userRow = await memory.findUserByEmail(emailCheck.email);
      if (!userRow) {
        return res.status(401).json({ ok: false, error: "Invalid email or password." });
      }
      if (!userRow.password_hash) {
        return res.status(401).json({
          ok: false,
          error: "This account uses Google Sign-In. Click Continue with Google or use Forgot Password to set a password.",
        });
      }
      if (!auth.verifyPassword(password, userRow.password_hash)) {
        return res.status(401).json({ ok: false, error: "Invalid email or password." });
      }
      return await issueUserSession(res, req, userRow, 200);
    } catch (err) {
      console.error("[Auth Login Error]", redactSecrets(err?.pgMessage || err?.message || err));
      return res.status(401).json({
        ok: false,
        error: safeAuthErrorMessage(err, "Could not sign in right now. Please try again."),
      });
    }
  });

  app.post("/api/auth/google", authLimiter, async (req, res) => {
    try {
      const idToken = String(req.body?.credential || req.body?.idToken || "").trim();
      const googleProfile = await auth.verifyGoogleIdToken(idToken);
      const user = await memory.upsertGoogleUser(googleProfile);
      return await issueUserSession(res, req, user, 200);
    } catch (err) {
      console.error("[Auth Google Error]", redactSecrets(err?.pgMessage || err?.message || err));
      return res.status(401).json({
        ok: false,
        error: safeAuthErrorMessage(err, "Google authentication failed."),
      });
    }
  });

  app.post("/api/auth/forgot-password", authLimiter, async (req, res) => {
    try {
      const emailCheck = auth.validateEmail(req.body?.email || "");
      if (!emailCheck.valid) {
        return res.status(400).json({ ok: false, error: emailCheck.error });
      }
      const email = emailCheck.email;
      const userRow = await memory.findUserByEmail(email);
      if (userRow) {
        const code = auth.generateSixDigitOtp();
        const codeHash = auth.hashResetOtp(email, code);
        const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
        await memory.setUserPasswordResetOtp(email, { codeHash, expiresAt });
        await sendPasswordResetOtpEmail(email, code).catch(() => {});
      }
      return res.json({
        ok: true,
        message: "If an account exists for that email, a 6-digit verification code has been sent.",
      });
    } catch (err) {
      console.error("[Auth Forgot Password Error]", redactSecrets(err?.pgMessage || err?.message || err));
      return res.status(500).json({
        ok: false,
        error: safeAuthErrorMessage(err, "Could not process password reset request."),
      });
    }
  });

  app.post("/api/auth/reset-password", authLimiter, async (req, res) => {
    try {
      const emailCheck = auth.validateEmail(req.body?.email || "");
      const code = String(req.body?.code || req.body?.otp || "").trim();
      const newPassword = String(req.body?.newPassword || req.body?.password || "");
      if (!emailCheck.valid) {
        return res.status(400).json({ ok: false, error: emailCheck.error });
      }
      const email = emailCheck.email;
      if (!/^\d{6}$/.test(code)) {
        return res.status(400).json({ ok: false, error: "Please enter the 6-digit verification code." });
      }
      const newPasswordHash = auth.hashPassword(newPassword);
      await memory.resetUserPasswordWithOtp(email, {
        code,
        verifyOtpFn: auth.verifyResetOtpHash,
        newPasswordHash,
      });
      return res.json({
        ok: true,
        message: "Password updated successfully! You can now sign in with your new password.",
      });
    } catch (err) {
      console.error("[Auth Reset Password Error]", redactSecrets(err?.pgMessage || err?.message || err));
      const status = err.statusCode || 400;
      return res.status(status).json({
        ok: false,
        error: safeAuthErrorMessage(err, "Password reset failed."),
      });
    }
  });

  app.get("/api/auth/me", async (req, res) => {
    const token = auth.extractSessionTokenFromRequest(req);
    const user = auth.verifySessionToken(token);
    if (!user) {
      return res.status(401).json({ ok: false, error: "Not authenticated." });
    }
    const cfg = await memory.getUserConfig(user.id, user.email).catch(() => null);
    return res.json({
      ok: true,
      user,
      onboarding_completed: Boolean(cfg?.onboarding_completed),
    });
  });

  app.post("/api/auth/logout", (req, res) => {
    res.clearCookie(auth.SESSION_COOKIE_NAME, {
      ...auth.getSessionCookieOptions(req),
      maxAge: 0,
    });
    return res.json({ ok: true });
  });

  app.delete("/api/account", auth.requireAuth, async (req, res) => {
    try {
      await memory.deleteUserAccount(req.user.id);
      res.clearCookie(auth.SESSION_COOKIE_NAME, {
        ...auth.getSessionCookieOptions(req),
        maxAge: 0,
      });
      return res.json({ ok: true, message: "Your account and personal data have been permanently deleted." });
    } catch (err) {
      console.error("[Account Delete Error]", redactSecrets(err?.message || err));
      return res.status(500).json({ ok: false, error: "Could not delete account right now. Please try again." });
    }
  });

  // -------------------------------------------------------------------------
  // Authenticated Per-User Agent Config (Onboarding, Tone, Modes, Quick Apps)
  // -------------------------------------------------------------------------
  app.get("/api/user/config", auth.requireAuth, async (req, res) => {
    try {
      const config = await memory.getUserConfig(req.user.id, req.user.email);
      res.json({ ok: true, config });
    } catch (err) {
      res.status(500).json({ ok: false, error: redactSecrets(err.message || "Could not load user config.") });
    }
  });

  app.put("/api/user/config", auth.requireAuth, async (req, res) => {
    try {
      if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
        return res.status(400).json({ ok: false, error: "Invalid config payload." });
      }
      const config = await memory.upsertUserConfig(req.user.id, req.user.email, req.body, {
        markOnboardingComplete: true,
      });
      return res.json({ ok: true, config });
    } catch (err) {
      return res.status(400).json({ ok: false, error: redactSecrets(err.message || "Could not save user config.") });
    }
  });

  app.post("/api/user/config/reset", auth.requireAuth, async (req, res) => {
    try {
      const reopenOnboarding = Boolean(req.body?.reopenOnboarding);
      const config = await memory.resetUserConfig(req.user.id, req.user.email, { reopenOnboarding });
      return res.json({ ok: true, config });
    } catch (err) {
      return res.status(400).json({ ok: false, error: redactSecrets(err.message || "Could not reset user config.") });
    }
  });

  // -------------------------------------------------------------------------
  // Authenticated Chat, Voice, TTS & Status Endpoints
  // -------------------------------------------------------------------------
  app.get("/api/status", auth.requireAuth, async (req, res) => {
    const [memories, goals, config] = await Promise.all([
      memory.listMemories(req.user.id),
      memory.listGoals(req.user.id),
      memory.getUserConfig(req.user.id, req.user.email),
    ]);
    res.json({
      ok: true,
      user: req.user,
      config,
      voiceEngine: voice.getActiveVoiceEngine(),
      muted: voice.isMuted(),
      cloudConnected: memory.isConnected,
      memoryCount: memories.length,
      goalCount: goals.length,
    });
  });

  app.get("/api/history", auth.requireAuth, async (req, res) => {
    const modeOrMood = String(req.query.modeId || req.query.mood || "study").trim();
    const channelKey = memory.normalizeChatChannel(modeOrMood);
    const items = await memory.getRecentChatHistory(req.user.id, channelKey, 25);
    res.json({ ok: true, mood: channelKey, modeId: channelKey, items });
  });

  app.post("/api/mood", auth.requireAuth, async (req, res) => {
    const requested = String(req.body?.modeId || req.body?.mood || "study").trim();
    const cfg = await memory.getUserConfig(req.user.id, req.user.email).catch(() => null);
    const resolved = brain.resolveActiveMode(cfg || {}, requested);
    res.json({ ok: true, mood: resolved.themeMood, modeId: resolved.mode.id, activeMode: resolved.mode });
  });

  app.post("/api/chat", auth.requireAuth, chatLimiter, async (req, res) => {
    try {
      const userText = String(req.body?.text || "").trim();
      const requestedMode = String(req.body?.modeId || req.body?.mood || "study").trim();
      const attachment = validateAttachmentPayload(req.body?.attachment || null);
      const shouldSpeak = req.body?.speak !== false;
      if (!userText && !attachment) {
        return res.status(400).json({ ok: false, error: "Empty message" });
      }
      const chatUsage = memory.checkAndIncrementDailyUsage(req.user.id, "chat", 1);
      if (!chatUsage.allowed) {
        return res.status(429).json({
          ok: false,
          capReached: true,
          error: `Daily chat limit (${chatUsage.cap}) reached for today. Your memories are safe—please check back tomorrow.`,
        });
      }
      const prompt = userText || `Please inspect attached file: ${attachment?.name || "file"}`;
      const result = await brain.askForUser(req.user, prompt, requestedMode, attachment);
      const themeMood = result.themeMood || (requestedMode === "partner" ? "partner" : "study");
      const ttsUsage = shouldSpeak && result.ttsText
        ? memory.checkAndIncrementDailyUsage(req.user.id, "tts", result.ttsText.length)
        : { allowed: false };
      const vData = ttsUsage.allowed
        ? await synthesizeFirstSentence(result.ttsText, shouldSpeak, themeMood)
        : { audioBase64: null, audioMime: null, audioFallback: shouldSpeak, engine: voice.FALLBACK_VOICE_ENGINE, remainingSentences: [], remainingSentenceTones: [] };
      return res.json({
        ok: true,
        reply: result.reply,
        actions: result.actions || [],
        timer: result.timer || null,
        audioBase64: vData.audioBase64,
        audioMime: vData.audioMime,
        audioFallback: vData.audioFallback,
        remainingSentences: vData.remainingSentences,
        remainingSentenceTones: vData.remainingSentenceTones,
        voiceEngine: vData.engine,
        model: result.model,
        mood: themeMood,
        modeId: result.activeMode?.id || requestedMode,
        activeMode: result.activeMode || null,
        memorySaved: Boolean(result.memorySaved),
        savedMemories: result.savedMemories || [],
      });
    } catch (err) {
      return res.status(err?.status || 500).json({ ok: false, error: redactSecrets(err.message || "Chat error") });
    }
  });

  app.post("/api/voice-chat", auth.requireAuth, chatLimiter, async (req, res) => {
    try {
      const audioBase64 = String(req.body?.audioBase64 || "").trim();
      const mimeType = String(req.body?.mimeType || "audio/webm").split(";")[0].trim();
      const requestedMode = String(req.body?.modeId || req.body?.mood || "partner").trim();
      const shouldSpeak = req.body?.speak !== false;
      if (!audioBase64) return res.status(400).json({ ok: false, error: "Missing audio" });

      const result = await brain.askAudioForUser(req.user, audioBase64, mimeType, requestedMode);
      if (result.silence) {
        return res.json({ ok: true, silence: true, timedOut: Boolean(result.timedOut) });
      }
      const themeMood = result.themeMood || (requestedMode === "study" ? "study" : "partner");
      const vData = await synthesizeFirstSentence(result.ttsText, shouldSpeak, themeMood);
      return res.json({
        ok: true,
        silence: false,
        heard: result.heard,
        reply: result.reply,
        actions: result.actions || [],
        timer: result.timer || null,
        audioBase64: vData.audioBase64,
        audioMime: vData.audioMime,
        audioFallback: vData.audioFallback,
        remainingSentences: vData.remainingSentences,
        remainingSentenceTones: vData.remainingSentenceTones,
        voiceEngine: vData.engine,
        mood: themeMood,
        modeId: result.activeMode?.id || requestedMode,
      });
    } catch (err) {
      return res.status(500).json({ ok: false, error: redactSecrets(err.message || "Voice chat error") });
    }
  });

  app.post("/api/voice-interrupt", auth.requireAuth, (req, res) => {
    const out = brain.recordInterruptedSpokenContext({
      userId: req.user.id,
      spokenPrefix: String(req.body?.spokenPrefix || ""),
      mood: req.body?.modeId || req.body?.mood || "partner",
    });
    res.json(out);
  });

  async function handleTtsRequest(req, res) {
    try {
      const text = String(req.body?.text || "").trim();
      if (!text) return res.status(204).end();
      const ttsUsage = memory.checkAndIncrementDailyUsage(req.user.id, "tts", text.length);
      if (!ttsUsage.allowed) {
        return res.json({
          ok: true,
          fallback: true,
          capReached: true,
          text,
          engine: voice.FALLBACK_VOICE_ENGINE,
        });
      }
      const tts = await voice.synthesizeSpeech(text, {
        tone: String(req.body?.tone || "").trim(),
        mood: String(req.body?.mood || "partner").trim(),
      });
      if (!tts.buffer) {
        return res.json({ ok: true, fallback: true, text, engine: tts.engine });
      }
      res.setHeader("Content-Type", tts.mime || "audio/mpeg");
      res.setHeader("X-Voice-Engine", tts.engine);
      return res.send(tts.buffer);
    } catch (err) {
      return res.status(500).json({ ok: false, error: redactSecrets(err.message || "TTS error") });
    }
  }
  app.post("/api/tts", auth.requireAuth, chatLimiter, handleTtsRequest);
  app.post("/api/speak", auth.requireAuth, chatLimiter, handleTtsRequest);

  app.post("/api/voice-toggle", auth.requireAuth, (req, res) => {
    voice.setMuted(Boolean(req.body?.muted));
    res.json({ ok: true, muted: voice.isMuted(), voiceEngine: voice.getActiveVoiceEngine() });
  });

  // -------------------------------------------------------------------------
  // Theme 7 Requirement 3: View, Edit & Delete Long-Term Memories (per user_id)
  // -------------------------------------------------------------------------
  app.get("/api/memories", auth.requireAuth, async (req, res) => {
    try {
      const category = String(req.query.category || "").trim();
      const items = await memory.listMemories(req.user.id, category);
      res.json({ ok: true, memories: items });
    } catch (err) {
      res.status(500).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  app.post("/api/memories", auth.requireAuth, async (req, res) => {
    try {
      const created = await memory.createMemory(req.user.id, {
        category: req.body?.category || "fact",
        content: req.body?.content || "",
        importance: req.body?.importance || 3,
      });
      res.status(201).json({ ok: true, memory: created });
    } catch (err) {
      res.status(400).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  app.patch("/api/memories/:id", auth.requireAuth, async (req, res) => {
    try {
      const updated = await memory.updateMemory(req.user.id, req.params.id, {
        category: req.body?.category,
        content: req.body?.content,
        importance: req.body?.importance,
      });
      if (!updated) {
        return res.status(404).json({ ok: false, error: "Memory not found for this user." });
      }
      return res.json({ ok: true, memory: updated });
    } catch (err) {
      return res.status(400).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  app.delete("/api/memories/:id", auth.requireAuth, async (req, res) => {
    try {
      const deleted = await memory.deleteMemory(req.user.id, req.params.id);
      if (!deleted) {
        return res.status(404).json({ ok: false, error: "Memory not found for this user." });
      }
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  // -------------------------------------------------------------------------
  // Theme 7 Requirement 5: Goals, Progress Tracking & Adaptive Plans
  // -------------------------------------------------------------------------
  app.get("/api/goals", auth.requireAuth, async (req, res) => {
    try {
      const goals = await memory.listGoals(req.user.id);
      res.json({ ok: true, goals });
    } catch (err) {
      res.status(500).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  app.post("/api/goals", auth.requireAuth, async (req, res) => {
    try {
      const goal = await memory.createGoal(req.user.id, {
        title: req.body?.title,
        domain: req.body?.domain || "study",
        target_date: req.body?.target_date || null,
        current_plan: req.body?.current_plan || "",
      });
      res.status(201).json({ ok: true, goal });
    } catch (err) {
      res.status(400).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  app.post("/api/goals/:id/progress", auth.requireAuth, async (req, res) => {
    try {
      const existing = await memory.getGoal(req.user.id, req.params.id);
      if (!existing) {
        return res.status(404).json({ ok: false, error: "Goal not found for this user." });
      }
      const deltaPercent = parseInt(req.body?.delta_percent ?? req.body?.delta ?? "10", 10) || 0;
      const note = String(req.body?.note || "").trim();
      const mood = String(req.body?.mood || "study").trim();

      const adaptedPlan = await brain.adaptGoalPlan({
        userProfile: req.user,
        goal: existing,
        deltaPercent,
        note,
      });

      const logged = await memory.logGoalProgress(req.user.id, req.params.id, {
        note,
        delta_percent: deltaPercent,
        mood,
        adapted_plan: adaptedPlan,
      });

      const suggestion = await memory.createProactiveSuggestion(req.user.id, {
        title: `Plan Adapted: ${logged.goal.title}`,
        message: `${logged.goal.progress_percent}% complete. Updated action plan: ${adaptedPlan}`,
        suggestion_type: "adaptation",
      });

      return res.json({
        ok: true,
        goal: logged.goal,
        log: logged.log,
        adaptedPlan,
        suggestion,
      });
    } catch (err) {
      return res.status(400).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  app.delete("/api/goals/:id", auth.requireAuth, async (req, res) => {
    try {
      const ok = await memory.deleteGoal(req.user.id, req.params.id);
      if (!ok) {
        return res.status(404).json({ ok: false, error: "Goal not found for this user." });
      }
      return res.json({ ok: true });
    } catch (err) {
      return res.status(500).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  // -------------------------------------------------------------------------
  // Theme 7 Requirement 4: Proactive Suggestions (Daily Plans & Reminders)
  // -------------------------------------------------------------------------
  async function handleProactiveSuggestions(req, res) {
    try {
      const force = req.query.refresh === "1";
      const suggestions = await memory.generateProactiveSuggestions(req.user.id, { force });
      res.json({ ok: true, suggestions });
    } catch (err) {
      res.status(500).json({ ok: false, error: redactSecrets(err.message) });
    }
  }
  app.get("/api/suggestions/proactive", auth.requireAuth, handleProactiveSuggestions);
  app.get("/api/suggestions", auth.requireAuth, handleProactiveSuggestions);

  app.post("/api/suggestions/:id/respond", auth.requireAuth, async (req, res) => {
    try {
      const action = String(req.body?.action || "accepted").trim().toLowerCase();
      const updated = await memory.respondToSuggestion(req.user.id, req.params.id, action);
      if (!updated) {
        return res.status(404).json({ ok: false, error: "Suggestion not found for this user." });
      }
      return res.json({ ok: true, suggestion: updated });
    } catch (err) {
      return res.status(400).json({ ok: false, error: redactSecrets(err.message) });
    }
  });

  // Optional same-origin static serving for local development if frontend/ sits beside backend/
  const localFrontendDir = path.resolve(BACKEND_DIR, "..", "frontend");
  if (fs.existsSync(localFrontendDir)) {
    app.use(express.static(localFrontendDir, { dotfiles: "deny" }));
    app.get("/privacy", (req, res) => res.sendFile(path.join(localFrontendDir, "privacy.html")));
    app.get("/terms", (req, res) => res.sendFile(path.join(localFrontendDir, "terms.html")));
    app.get(["/", "/index.html"], (req, res) => res.sendFile(path.join(localFrontendDir, "index.html")));
    app.get("*", (req, res, next) => {
      if (req.path.startsWith("/api/")) return next();
      const page404 = path.join(localFrontendDir, "404.html");
      if (fs.existsSync(page404)) return res.status(404).sendFile(page404);
      return res.status(404).send("Not Found");
    });
  }

  app.use((err, req, res, _next) => {
    const isProd = process.env.NODE_ENV === "production";
    console.error("[Server Error]", redactSecrets(err?.message || err));
    res.status(err?.status || 500).json({
      ok: false,
      error: isProd ? "An unexpected server error occurred." : redactSecrets(err?.message || "Server error"),
    });
  });

  return app;
}

function startServer(port = parseInt(process.env.PORT || "3000", 10) || 3000) {
  const app = createApp();
  const server = app.listen(port, "0.0.0.0", () => {
    console.log(`[Vani Cloud API] Listening on port ${port} (memory: ${memory.isConnected ? "Supabase" : "In-Memory"})`);
  });
  return { app, server };
}

if (require.main === module) {
  startServer();
}

module.exports = { createApp, startServer, setResetEmailSenderForTest };
