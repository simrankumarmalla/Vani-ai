const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { OAuth2Client } = require("google-auth-library");

const SESSION_COOKIE_NAME = "vani_session";
const DEV_FALLBACK_SECRET = crypto.randomBytes(32).toString("hex");

let _googleClient = null;
let _customVerifier = null;

function getGoogleClientId() {
  return String(process.env.GOOGLE_CLIENT_ID || "").trim();
}

function getSessionSecret() {
  const configured = String(process.env.SESSION_SECRET || "").trim();
  if (configured) return configured;
  if (process.env.NODE_ENV === "production") {
    throw new Error("SESSION_SECRET must be configured in production.");
  }
  return DEV_FALLBACK_SECRET;
}

function getGoogleClient() {
  const clientId = getGoogleClientId();
  if (!_googleClient || _googleClient._clientId !== clientId) {
    _googleClient = new OAuth2Client(clientId || undefined);
  }
  return _googleClient;
}

function setGoogleVerifierForTest(fn) {
  _customVerifier = typeof fn === "function" ? fn : null;
}

async function verifyGoogleIdToken(idToken) {
  const token = String(idToken || "").trim();
  if (!token) {
    throw new Error("Missing Google credential token.");
  }

  let payload;
  if (_customVerifier) {
    payload = await _customVerifier(token);
  } else {
    const clientId = getGoogleClientId();
    if (!clientId) {
      throw new Error("GOOGLE_CLIENT_ID is not configured on the backend.");
    }
    const client = getGoogleClient();
    const ticket = await client.verifyIdToken({
      idToken: token,
      audience: clientId,
    });
    payload = ticket.getPayload();
  }

  if (!payload || !payload.sub || !payload.email) {
    throw new Error("Invalid Google token payload.");
  }
  if (payload.email_verified !== true) {
    throw new Error("Google email address is not verified.");
  }
  const allowedIssuers = new Set(["accounts.google.com", "https://accounts.google.com"]);
  if (payload.iss && !allowedIssuers.has(String(payload.iss))) {
    throw new Error("Invalid Google token issuer.");
  }

  return {
    google_sub: String(payload.sub),
    email: String(payload.email).toLowerCase(),
    name: String(payload.name || payload.email.split("@")[0] || "User").trim(),
    avatar_url: String(payload.picture || "").trim(),
  };
}

function signSessionToken(user) {
  const payload = {
    sub: String(user.id),
    email: String(user.email || ""),
    name: String(user.name || ""),
    avatar_url: String(user.avatar_url || ""),
  };
  return jwt.sign(payload, getSessionSecret(), {
    algorithm: "HS256",
    expiresIn: "7d",
  });
}

function verifySessionToken(token) {
  if (!token) return null;
  try {
    const decoded = jwt.verify(String(token), getSessionSecret(), { algorithms: ["HS256"] });
    if (!decoded || !decoded.sub) return null;
    return {
      id: String(decoded.sub),
      email: String(decoded.email || ""),
      name: String(decoded.name || "User"),
      avatar_url: String(decoded.avatar_url || ""),
    };
  } catch {
    return null;
  }
}

function extractSessionTokenFromRequest(req) {
  if (req.cookies && req.cookies[SESSION_COOKIE_NAME]) {
    return String(req.cookies[SESSION_COOKIE_NAME]).trim();
  }
  const authHeader = String(req.headers && req.headers.authorization || "").trim();
  if (/^Bearer\s+/i.test(authHeader)) {
    return authHeader.replace(/^Bearer\s+/i, "").trim();
  }
  return "";
}

function getSessionCookieOptions(req) {
  const isProd = process.env.NODE_ENV === "production";
  const isHttps =
    Boolean(req?.secure) ||
    String(req?.headers?.["x-forwarded-proto"] || "").toLowerCase().includes("https");
  const useCrossSite = isProd || isHttps;
  return {
    httpOnly: true,
    secure: useCrossSite,
    sameSite: useCrossSite ? "none" : "lax",
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  };
}

function requireAuth(req, res, next) {
  const token = extractSessionTokenFromRequest(req);
  const user = verifySessionToken(token);
  if (!user) {
    return res.status(401).json({
      ok: false,
      error: "Authentication required. Please sign in to continue.",
    });
  }
  req.user = user;
  return next();
}

function requireAdmin(req, res, next) {
  const adminKey = String(process.env.ADMIN_API_KEY || "").trim();
  const providedKey = String(req.headers?.["x-admin-key"] || "").trim();
  if (adminKey && providedKey) {
    try {
      const a = Buffer.from(adminKey);
      const b = Buffer.from(providedKey);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        return next();
      }
    } catch {}
  }

  const userEmail = String(req.user?.email || "").trim().toLowerCase();
  const allowedAdmins = String(process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  if (userEmail && allowedAdmins.includes(userEmail)) {
    return next();
  }

  return res.status(403).json({
    ok: false,
    error: "Forbidden: administrator privileges required.",
  });
}

function hashPassword(password) {
  const pwd = String(password || "");
  if (pwd.length < 6) {
    throw new Error("Password must be at least 6 characters.");
  }
  return bcrypt.hashSync(pwd, 10);
}

function verifyPassword(password, storedHash) {
  const pwd = String(password || "");
  const hashStr = String(storedHash || "");
  if (!pwd || !hashStr) return false;
  if (hashStr.startsWith("$2a$") || hashStr.startsWith("$2b$") || hashStr.startsWith("$2y$")) {
    try {
      return bcrypt.compareSync(pwd, hashStr);
    } catch {
      return false;
    }
  }
  const parts = hashStr.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hexKey] = parts;
  if (!salt || !hexKey) return false;
  try {
    const derived = crypto.scryptSync(pwd, salt, 64);
    const expected = Buffer.from(hexKey, "hex");
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function generateSixDigitOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function hashResetOtp(email, code) {
  const cleanEmail = String(email || "").trim().toLowerCase();
  const cleanCode = String(code || "").trim();
  return crypto
    .createHmac("sha256", getSessionSecret())
    .update(`vani-reset:${cleanEmail}:${cleanCode}`)
    .digest("hex");
}

function verifyResetOtpHash(email, code, expectedHash) {
  const cleanCode = String(code || "").trim();
  const expected = String(expectedHash || "").trim();
  if (!/^\d{6}$/.test(cleanCode) || !/^[0-9a-f]{64}$/i.test(expected)) return false;
  const computed = hashResetOtp(email, cleanCode);
  try {
    return crypto.timingSafeEqual(Buffer.from(computed, "hex"), Buffer.from(expected, "hex"));
  } catch {
    return false;
  }
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function normalizeEmail(raw = "") {
  return String(raw || "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .trim()
    .toLowerCase();
}

function validateEmail(raw = "") {
  const email = normalizeEmail(raw);
  if (!email) {
    return { valid: false, email: "", error: "Please enter your email address." };
  }
  const atIdx = email.indexOf("@");
  if (atIdx <= 0) {
    return {
      valid: false,
      email,
      error: "Please enter a valid email address with '@' (for example: name@gmail.com).",
    };
  }
  const domainPart = email.slice(atIdx + 1);
  if (!domainPart.includes(".")) {
    return {
      valid: false,
      email,
      error: "Please include a domain ending like .com or .in in your email (for example: name@gmail.com).",
    };
  }
  if (!EMAIL_REGEX.test(email)) {
    return {
      valid: false,
      email,
      error: "Please enter a valid email address (for example: name@gmail.com).",
    };
  }
  return { valid: true, email, error: "" };
}

module.exports = {
  SESSION_COOKIE_NAME,
  EMAIL_REGEX,
  normalizeEmail,
  validateEmail,
  getGoogleClientId,
  setGoogleVerifierForTest,
  verifyGoogleIdToken,
  hashPassword,
  verifyPassword,
  generateSixDigitOtp,
  hashResetOtp,
  verifyResetOtpHash,
  signSessionToken,
  verifySessionToken,
  extractSessionTokenFromRequest,
  getSessionCookieOptions,
  requireAuth,
  requireAdmin,
};
