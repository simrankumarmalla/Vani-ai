const crypto = require("crypto");
const { redactSecrets } = require("./env");

const VALID_MEMORY_CATEGORIES = new Set(["goal", "preference", "habit", "fact", "progress"]);
const VALID_GOAL_DOMAINS = new Set(["study", "career", "fitness", "finance", "productivity"]);
const VALID_SUGGESTION_STATUS = new Set(["pending", "accepted", "dismissed"]);
const VALID_USERS_COLUMNS = new Set([
  "id",
  "email",
  "name",
  "full_name",
  "username",
  "password_hash",
  "auth_provider",
  "provider",
  "google_sub",
  "avatar_url",
  "reset_code_hash",
  "reset_code_expires_at",
  "created_at",
  "updated_at",
]);
const OPTIONAL_USERS_COLUMNS = new Set([
  "name",
  "full_name",
  "username",
  "avatar_url",
  "auth_provider",
  "provider",
  "reset_code_hash",
  "reset_code_expires_at",
  "created_at",
  "updated_at",
]);

const DEFAULT_AGENT_NAME = "VANI";
const DEFAULT_TONE_PROMPT = "Warm, natural, supportive, and concise";
const DEFAULT_CUSTOM_MODES = [
  { id: "mode_1", label: "Study", theme: "blue", tone: "Clear, focused, encouraging" },
  { id: "mode_2", label: "Life Partner", theme: "pink", tone: "Warm, affectionate, attentive" },
];
const DEFAULT_QUICK_APPS = [
  { id: "nxtwave", name: "NxtWave", url: "https://learning.ccbp.in/", category: "web" },
  { id: "youtube", name: "YouTube", url: "https://www.youtube.com", category: "web" },
  { id: "github", name: "GitHub", url: "https://github.com", category: "web" },
  { id: "gmail", name: "Gmail", url: "https://mail.google.com", category: "web" },
];

function cloneJsonList(list) {
  return JSON.parse(JSON.stringify(list));
}

function normalizeChatChannel(raw = "study") {
  const clean = String(raw || "study").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
  return (clean || "study").slice(0, 64);
}

function normalizeModeTheme(raw = "blue") {
  const t = String(raw || "").trim().toLowerCase();
  return t === "pink" || t === "partner" || t === "rose" ? "pink" : "blue";
}

function sanitizeSafeWebUrl(rawUrl) {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) throw new Error("Quick App URL cannot be empty.");
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : /^[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed)
      ? `https://${trimmed}`
      : trimmed;
  let parsed;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(`Invalid Quick App URL: ${trimmed.slice(0, 60)}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Quick App URLs must use http:// or https://");
  }
  return parsed.toString();
}

function buildDefaultUserConfig(userId, email = "") {
  return {
    id: null,
    user_id: String(userId || "").trim(),
    email: String(email || "").trim().toLowerCase(),
    onboarding_completed: false,
    agent_name: DEFAULT_AGENT_NAME,
    user_nickname: "",
    tone_prompt: DEFAULT_TONE_PROMPT,
    custom_modes: cloneJsonList(DEFAULT_CUSTOM_MODES),
    quick_apps: cloneJsonList(DEFAULT_QUICK_APPS),
    updated_at: new Date().toISOString(),
  };
}

function sanitizeUserConfigPatch(patch = {}, existing = null) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    throw new Error("Config payload must be a JSON object.");
  }
  const base = existing || buildDefaultUserConfig("", "");
  const out = {
    agent_name: base.agent_name || DEFAULT_AGENT_NAME,
    user_nickname: base.user_nickname || "",
    tone_prompt: base.tone_prompt || DEFAULT_TONE_PROMPT,
    custom_modes: Array.isArray(base.custom_modes) && base.custom_modes.length
      ? cloneJsonList(base.custom_modes)
      : cloneJsonList(DEFAULT_CUSTOM_MODES),
    quick_apps: Array.isArray(base.quick_apps)
      ? cloneJsonList(base.quick_apps)
      : cloneJsonList(DEFAULT_QUICK_APPS),
  };

  if (patch.agent_name !== undefined) {
    const cleanName = String(patch.agent_name || "").trim().slice(0, 40);
    out.agent_name = cleanName || DEFAULT_AGENT_NAME;
  }
  if (patch.user_nickname !== undefined) {
    out.user_nickname = String(patch.user_nickname || "").trim().slice(0, 60);
  }
  if (patch.tone_prompt !== undefined) {
    const cleanTone = String(patch.tone_prompt || "").trim().slice(0, 800);
    out.tone_prompt = cleanTone || DEFAULT_TONE_PROMPT;
  }

  if (patch.custom_modes !== undefined) {
    if (!Array.isArray(patch.custom_modes) || patch.custom_modes.length === 0) {
      throw new Error("At least one mode is required in custom_modes.");
    }
    const seenIds = new Set();
    out.custom_modes = patch.custom_modes.slice(0, 8).map((item, idx) => {
      if (!item || typeof item !== "object") {
        throw new Error(`Invalid mode entry at index ${idx}.`);
      }
      let modeId = String(item.id || `mode_${idx + 1}`).trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
      if (!modeId || seenIds.has(modeId)) modeId = `mode_${idx + 1}`;
      while (seenIds.has(modeId)) modeId = `${modeId}_${idx + 1}`;
      seenIds.add(modeId);
      const label = String(item.label || `Mode ${idx + 1}`).trim().slice(0, 32) || `Mode ${idx + 1}`;
      const theme = normalizeModeTheme(item.theme);
      const tone = String(item.tone || out.tone_prompt).trim().slice(0, 240) || out.tone_prompt;
      return { id: modeId.slice(0, 40), label, theme, tone };
    });
  }

  if (patch.quick_apps !== undefined) {
    if (!Array.isArray(patch.quick_apps)) {
      throw new Error("quick_apps must be an array.");
    }
    const seenAppIds = new Set();
    out.quick_apps = patch.quick_apps.slice(0, 30).map((item, idx) => {
      if (!item || typeof item !== "object") {
        throw new Error(`Invalid Quick App entry at index ${idx}.`);
      }
      const name = String(item.name || item.label || "").trim().slice(0, 40);
      if (!name) throw new Error("Quick App name cannot be empty.");
      const url = sanitizeSafeWebUrl(item.url || "");
      let appId = String(item.id || name).trim().toLowerCase().replace(/[^a-z0-9_-]/g, "");
      if (!appId) appId = `app_${idx + 1}`;
      while (seenAppIds.has(appId)) appId = `${appId}_${idx + 1}`;
      seenAppIds.add(appId);
      const category = String(item.category || "web").trim().toLowerCase().slice(0, 24) || "web";
      return { id: appId.slice(0, 40), name, url, category };
    });
  }

  return out;
}

function normalizeCategory(raw = "fact") {
  const c = String(raw || "").trim().toLowerCase();
  if (VALID_MEMORY_CATEGORIES.has(c)) return c;
  if (c.includes("goal") || c.includes("target") || c.includes("aim")) return "goal";
  if (c.includes("pref") || c.includes("like") || c.includes("style")) return "preference";
  if (c.includes("habit") || c.includes("routine") || c.includes("daily")) return "habit";
  if (c.includes("prog") || c.includes("done") || c.includes("streak")) return "progress";
  return "fact";
}

function normalizeDomain(raw = "study") {
  const d = String(raw || "").trim().toLowerCase();
  if (VALID_GOAL_DOMAINS.has(d)) return d;
  if (d.includes("career") || d.includes("job") || d.includes("interview")) return "career";
  if (d.includes("fit") || d.includes("gym") || d.includes("health") || d.includes("run")) return "fitness";
  if (d.includes("fin") || d.includes("money") || d.includes("save") || d.includes("budget")) return "finance";
  if (d.includes("prod") || d.includes("time") || d.includes("focus")) return "productivity";
  return "study";
}

class CloudMemoryStore {
  constructor() {
    this.url = (process.env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
    const svcKey = String(process.env.SUPABASE_SERVICE_KEY || "").trim();
    const altKey = String(process.env.SUPABASE_KEY || "").trim();
    const isPubKey = (k) => {
      if (!k) return false;
      if (k.startsWith("sb_publishable_")) return true;
      if (k.split(".").length === 3) {
        try {
          const jwtPayload = JSON.parse(Buffer.from(k.split(".")[1], "base64url").toString("utf8"));
          return Boolean(jwtPayload && jwtPayload.role === "anon");
        } catch {}
      }
      return false;
    };
    this.key = (!isPubKey(svcKey) && svcKey) || (!isPubKey(altKey) && altKey) || svcKey || altKey;
    const forceOffline = String(process.env.VANI_CLOUD_MEMORY_OFFLINE || "").trim() === "1";
    this._isPublishableKey = isPubKey(this.key);
    if (this._isPublishableKey) {
      console.error(
        "[Vani Config Error] SUPABASE_SERVICE_KEY appears to be a public anon/publishable key. Replace it with Supabase's secret/service_role key."
      );
    }
    this._connected = Boolean(
      !forceOffline &&
        this.url &&
        this.key &&
        !this.url.includes("your-project") &&
        !this.key.includes("your_supabase")
    );

    // Per-user isolated fallback store for local offline development & automated tests
    this._memUsers = new Map();
    this._memMemories = new Map();     // userId -> array
    this._memGoals = new Map();        // userId -> array
    this._memLogs = new Map();         // userId -> array
    this._memSuggestions = new Map();  // userId -> array
    this._memChats = new Map();        // userId -> array
    this._memConfigs = new Map();      // userId -> config object
    this._memResetOtps = new Map();    // email -> { codeHash, expiresAt } fallback
    this._dailyUsage = new Map();      // `${userId}:${YYYY-MM-DD}` -> { chatCount, ttsChars }
  }

  get isConnected() {
    return this._connected;
  }

  _bucket(map, userId) {
    const uid = String(userId);
    if (!map.has(uid)) map.set(uid, []);
    return map.get(uid);
  }

  async _rest(table, query = "", { method = "GET", body = null, prefer = "" } = {}) {
    if (!this.url || !this.key) throw new Error("Supabase not configured");
    const endpoint = `${this.url}/rest/v1/${table}${query ? `?${query}` : ""}`;
    const headers = {
      apikey: this.key,
      "Content-Type": "application/json",
    };
    // Legacy Supabase service_role keys are JWTs (eyJ...); modern sb_secret_ keys must only be sent in apikey.
    if (!this.key.startsWith("sb_")) {
      headers.Authorization = `Bearer ${this.key}`;
    }
    if (prefer) headers.Prefer = prefer;

    const timeoutMs = Math.max(200, parseInt(process.env.VANI_SUPABASE_TIMEOUT_MS || "15000", 10) || 15000);
    const res = await fetch(endpoint, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) {
      const txt = await res.text().catch(() => "");
      let errJson = null;
      try { errJson = txt ? JSON.parse(txt) : null; } catch {}
      const pgCode = String(errJson?.code || "").trim();
      const pgMessage = redactSecrets(errJson?.message || txt || `HTTP ${res.status}`);
      const colMatch = pgMessage.match(/Could not find the '([^']+)' column of '([^']+)'/i);
      const missingColumn = colMatch ? colMatch[1] : "";

      if (colMatch) {
        console.error(
          `[Supabase Schema Error] table="${colMatch[2]}" column="${colMatch[1]}" status=${res.status} (PGRST204)`
        );
      } else {
        console.error(
          `[Supabase HTTP ${res.status}] table="${table}" code="${pgCode || "unknown"}": ${pgMessage.slice(0, 220)}`
        );
      }

      if (res.status === 401 && /42501|permission denied for table/i.test(`${pgCode} ${pgMessage}`)) {
        const hint = this._isPublishableKey
          ? "Render SUPABASE_SERVICE_KEY is set to the public anon/publishable key. Replace it with your Supabase Secret (service_role) key in Render Environment Variables."
          : "Supabase denied table access (42501). Ensure Render SUPABASE_SERVICE_KEY uses the Supabase Secret (service_role) key and supabase_schema.sql has been executed.";
        const err = new Error(hint);
        err.statusCode = 500;
        err.pgCode = pgCode;
        err.pgMessage = pgMessage;
        throw err;
      }

      if (pgCode === "23505") {
        const err = new Error("An account with this email already exists. Sign in instead.");
        err.statusCode = 409;
        err.pgCode = pgCode;
        err.pgMessage = pgMessage;
        throw err;
      }

      let safeClientMsg = "Could not save data to the database. Please try again.";
      if (pgCode === "PGRST205" || pgCode === "42P01") {
        safeClientMsg = `Database schema error (${pgCode}): table '${table}' is missing. Please run supabase_schema.sql in Supabase SQL Editor.`;
      } else if (pgCode === "PGRST204" && missingColumn) {
        safeClientMsg = `Database schema error (PGRST204): column '${missingColumn}' is missing on '${table}'. Please run supabase_schema.sql in Supabase SQL Editor.`;
      } else if (pgCode === "23502") {
        const nnCol = pgMessage.match(/null value in column "([^"]+)"/i)?.[1] || "unknown";
        safeClientMsg = `Database constraint error (23502): column '${nnCol}' on '${table}' cannot be null. Please run supabase_schema.sql in Supabase SQL Editor.`;
      } else if (pgCode === "42703") {
        safeClientMsg = `Database schema error (42703) on '${table}'. Please run supabase_schema.sql in Supabase SQL Editor.`;
      }

      const err = new Error(safeClientMsg);
      err.statusCode = res.status >= 500 ? 502 : 400;
      err.pgCode = pgCode;
      err.pgMessage = pgMessage;
      err.missingColumn = missingColumn;
      throw err;
    }
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  // -------------------------------------------------------------------------
  // Users
  // -------------------------------------------------------------------------
  _sanitizeUsersPayload(payload = {}) {
    const clean = {};
    for (const [key, val] of Object.entries(payload || {})) {
      if (!VALID_USERS_COLUMNS.has(key) || val === undefined) continue;
      // Keep avatar_url optional so users without a photo never require it
      if (key === "avatar_url" && (val === null || String(val).trim() === "")) continue;
      clean[key] = val;
    }
    return clean;
  }

  async _writeUsersSafely(query = "", { method = "POST", body = {}, prefer = "", emailFallback = "" } = {}) {
    const payload = this._sanitizeUsersPayload(body);
    for (let attempt = 0; attempt < 10; attempt += 1) {
      try {
        return await this._rest("users", query, { method, body: payload, prefer });
      } catch (err) {
        const pgMsg = String(err?.pgMessage || err?.message || "");
        const missingCol = err?.missingColumn || (pgMsg.match(/Could not find the '([^']+)' column of 'users'/i)?.[1] || "");
        if (missingCol && OPTIONAL_USERS_COLUMNS.has(missingCol) && missingCol in payload) {
          delete payload[missingCol];
          continue;
        }
        const isNotNull = err?.pgCode === "23502" || /23502|not-null constraint/i.test(pgMsg);
        if (isNotNull) {
          const nnCol = pgMsg.match(/null value in column "([^"]+)"/i)?.[1] || "";
          if ((nnCol === "google_sub" || (!nnCol && payload.google_sub === null)) && emailFallback && payload.google_sub === null) {
            payload.google_sub = `email:${emailFallback}`;
            continue;
          }
          if (nnCol === "id" && !payload.id) {
            payload.id = crypto.randomUUID();
            continue;
          }
          if (nnCol === "full_name" && !payload.full_name) {
            payload.full_name = payload.name || (emailFallback ? emailFallback.split("@")[0] : "") || "User";
            continue;
          }
          if (nnCol === "username" && !payload.username) {
            payload.username = (emailFallback ? emailFallback.split("@")[0] : "user").replace(/[^a-zA-Z0-9_.-]/g, "") || "user";
            continue;
          }
          if ((nnCol === "avatar_url" || nnCol === "name") && !payload[nnCol]) {
            payload[nnCol] = "";
            continue;
          }
          if (nnCol === "password_hash" && payload.password_hash === undefined) {
            payload.password_hash = "";
            continue;
          }
          if ((nnCol === "auth_provider" || nnCol === "provider") && !payload[nnCol]) {
            payload[nnCol] = emailFallback ? "email" : "google";
            continue;
          }
          if ((nnCol === "created_at" || nnCol === "updated_at") && !payload[nnCol]) {
            payload[nnCol] = new Date().toISOString();
            continue;
          }
        }
        throw err;
      }
    }
    return this._rest("users", query, { method, body: payload, prefer });
  }

  _toPublicUser(row) {
    if (!row) return null;
    const hasGoogle = Boolean(row.google_sub && !String(row.google_sub).startsWith("email:"));
    const derivedProvider = row.password_hash && hasGoogle
      ? "both"
      : hasGoogle
        ? "google"
        : "email";
    return {
      id: row.id,
      email: row.email || "",
      name: row.name || row.full_name || "",
      avatar_url: row.avatar_url || "",
      auth_provider: row.auth_provider || row.provider || derivedProvider,
    };
  }

  async findUserByEmail(email) {
    const cleanEmail = String(email || "").replace(/[\u200B-\u200D\uFEFF]/g, "").trim().toLowerCase();
    if (!cleanEmail) return null;

    if (this._connected) {
      const rows = await this._rest("users", `email=eq.${encodeURIComponent(cleanEmail)}&select=*&limit=1`);
      return Array.isArray(rows) && rows[0] ? rows[0] : null;
    }

    for (const u of this._memUsers.values()) {
      if (u.email === cleanEmail) return u;
    }
    return null;
  }

  async registerEmailUser({ email, passwordHash, name = "" }) {
    const cleanEmail = String(email || "").replace(/[\u200B-\u200D\uFEFF]/g, "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      const hasAtNoDot = cleanEmail.includes("@") && !cleanEmail.split("@").pop().includes(".");
      const err = new Error(
        hasAtNoDot
          ? "Please include a domain ending like .com or .in in your email (for example: name@gmail.com)."
          : "Please enter a valid email address."
      );
      err.statusCode = 400;
      throw err;
    }
    if (!passwordHash) {
      const err = new Error("Password is required.");
      err.statusCode = 400;
      throw err;
    }

    const existing = await this.findUserByEmail(cleanEmail);
    if (existing) {
      const err = new Error("An account with this email already exists. Sign in instead.");
      err.statusCode = 409;
      throw err;
    }

    const cleanName = String(name || cleanEmail.split("@")[0] || "User").trim().slice(0, 80);

    if (this._connected) {
      const rows = await this._writeUsersSafely("", {
        method: "POST",
        body: {
          google_sub: null,
          email: cleanEmail,
          name: cleanName,
          password_hash: passwordHash,
          auth_provider: "email",
        },
        prefer: "return=representation",
        emailFallback: cleanEmail,
      });
      const created = Array.isArray(rows) ? rows[0] : rows;
      const pub = this._toPublicUser(created);
      await this.ensureUserConfigExists(pub.id, pub.email).catch(() => {});
      return pub;
    }

    const created = {
      id: crypto.randomUUID(),
      google_sub: null,
      email: cleanEmail,
      name: cleanName,
      avatar_url: "",
      password_hash: passwordHash,
      auth_provider: "email",
      reset_code_hash: null,
      reset_code_expires_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    this._memUsers.set(created.id, created);
    const pub = this._toPublicUser(created);
    await this.ensureUserConfigExists(pub.id, pub.email).catch(() => {});
    return pub;
  }

  async upsertGoogleUser({ google_sub, email, name, avatar_url }) {
    const cleanEmail = String(email || "").trim().toLowerCase();
    const cleanSub = String(google_sub || "").trim();
    if (!cleanSub || !cleanEmail) throw new Error("Valid Google sub and email required.");

    if (this._connected) {
      const existingByEmail = await this.findUserByEmail(cleanEmail);
      const cleanAvatar = String(avatar_url || existingByEmail?.avatar_url || "").trim();
      let userRow = null;
      if (existingByEmail) {
        const nextProvider = existingByEmail.password_hash ? "both" : "google";
        const updated = await this._writeUsersSafely(`id=eq.${encodeURIComponent(existingByEmail.id)}`, {
          method: "PATCH",
          body: {
            google_sub: cleanSub,
            name: existingByEmail.name || String(name || "").trim(),
            avatar_url: cleanAvatar || undefined,
            auth_provider: nextProvider,
            updated_at: new Date().toISOString(),
          },
          prefer: "return=representation",
          emailFallback: cleanEmail,
        });
        userRow = Array.isArray(updated) && updated[0] ? updated[0] : existingByEmail;
      } else {
        const rows = await this._writeUsersSafely("on_conflict=google_sub", {
          method: "POST",
          body: {
            google_sub: cleanSub,
            email: cleanEmail,
            name: String(name || "").trim(),
            avatar_url: String(avatar_url || "").trim() || undefined,
            auth_provider: "google",
          },
          prefer: "resolution=merge-duplicates,return=representation",
          emailFallback: cleanEmail,
        });
        userRow = Array.isArray(rows) && rows[0] ? rows[0] : null;
        if (!userRow) {
          const fetched = await this._rest("users", `google_sub=eq.${encodeURIComponent(cleanSub)}&limit=1`);
          userRow = Array.isArray(fetched) && fetched[0] ? fetched[0] : null;
        }
      }
      if (userRow) {
        const pub = this._toPublicUser(userRow);
        await this.ensureUserConfigExists(pub.id, pub.email).catch(() => {});
        return pub;
      }
    }

    for (const u of this._memUsers.values()) {
      if (u.google_sub === cleanSub || u.email === cleanEmail) {
        u.google_sub = cleanSub;
        u.name = String(u.name || name || "").trim();
        u.avatar_url = String(avatar_url || u.avatar_url || "").trim();
        u.auth_provider = u.password_hash ? "both" : "google";
        u.updated_at = new Date().toISOString();
        const pub = this._toPublicUser(u);
        await this.ensureUserConfigExists(pub.id, pub.email).catch(() => {});
        return pub;
      }
    }
    const created = {
      id: crypto.randomUUID(),
      google_sub: cleanSub,
      email: cleanEmail,
      name: String(name || "").trim(),
      avatar_url: String(avatar_url || "").trim(),
      password_hash: "",
      auth_provider: "google",
      reset_code_hash: null,
      reset_code_expires_at: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    this._memUsers.set(created.id, created);
    const pub = this._toPublicUser(created);
    await this.ensureUserConfigExists(pub.id, pub.email).catch(() => {});
    return pub;
  }

  async setUserPasswordResetOtp(email, { codeHash, expiresAt }) {
    const cleanEmail = String(email || "").trim().toLowerCase();
    const userRow = await this.findUserByEmail(cleanEmail);
    if (!userRow) return null;

    this._memResetOtps.set(cleanEmail, { codeHash, expiresAt });

    if (this._connected) {
      await this._writeUsersSafely(`id=eq.${encodeURIComponent(userRow.id)}`, {
        method: "PATCH",
        body: {
          reset_code_hash: codeHash,
          reset_code_expires_at: expiresAt,
          updated_at: new Date().toISOString(),
        },
        emailFallback: cleanEmail,
      });
      return this._toPublicUser(userRow);
    }

    userRow.reset_code_hash = codeHash;
    userRow.reset_code_expires_at = expiresAt;
    userRow.updated_at = new Date().toISOString();
    return this._toPublicUser(userRow);
  }

  async resetUserPasswordWithOtp(email, { code, verifyOtpFn, newPasswordHash }) {
    const cleanEmail = String(email || "").trim().toLowerCase();
    const userRow = await this.findUserByEmail(cleanEmail);
    if (!userRow) {
      const err = new Error("Invalid or expired verification code.");
      err.statusCode = 400;
      throw err;
    }

    const memOtp = this._memResetOtps.get(cleanEmail);
    const expectedHash = userRow.reset_code_hash || memOtp?.codeHash || "";
    const expiresRaw = userRow.reset_code_expires_at || memOtp?.expiresAt || "";
    const expiresMs = expiresRaw ? Date.parse(expiresRaw) : 0;

    if (!expectedHash || !expiresMs || Date.now() > expiresMs || !verifyOtpFn(cleanEmail, code, expectedHash)) {
      const err = new Error("Invalid or expired verification code.");
      err.statusCode = 400;
      throw err;
    }

    this._memResetOtps.delete(cleanEmail);
    const hasGoogle = Boolean(userRow.google_sub && !String(userRow.google_sub).startsWith("email:"));
    const nextProvider = hasGoogle ? "both" : "email";

    if (this._connected) {
      const rows = await this._writeUsersSafely(`id=eq.${encodeURIComponent(userRow.id)}`, {
        method: "PATCH",
        body: {
          password_hash: newPasswordHash,
          auth_provider: nextProvider,
          reset_code_hash: null,
          reset_code_expires_at: null,
          updated_at: new Date().toISOString(),
        },
        prefer: "return=representation",
        emailFallback: cleanEmail,
      });
      const updated = Array.isArray(rows) && rows[0] ? rows[0] : userRow;
      return this._toPublicUser(updated);
    }

    userRow.password_hash = newPasswordHash;
    userRow.auth_provider = nextProvider;
    userRow.reset_code_hash = null;
    userRow.reset_code_expires_at = null;
    userRow.updated_at = new Date().toISOString();
    return this._toPublicUser(userRow);
  }

  checkAndIncrementDailyUsage(userId, kind = "chat", amount = 1) {
    const uid = String(userId || "").trim();
    if (!uid) return { allowed: true, used: 0, cap: Infinity };
    const dayKey = new Date().toISOString().slice(0, 10);
    const key = `${uid}:${dayKey}`;
    const entry = this._dailyUsage.get(key) || { chatCount: 0, ttsChars: 0 };

    if (kind === "tts") {
      const cap = Math.max(1, parseInt(process.env.DAILY_TTS_CHAR_CAP || "40000", 10) || 40000);
      const next = entry.ttsChars + Math.max(0, Number(amount) || 0);
      if (next > cap) {
        return { allowed: false, used: entry.ttsChars, cap, remaining: Math.max(0, cap - entry.ttsChars) };
      }
      entry.ttsChars = next;
      this._dailyUsage.set(key, entry);
      return { allowed: true, used: next, cap, remaining: Math.max(0, cap - next) };
    }

    const cap = Math.max(
      1,
      parseInt(process.env.DAILY_CHAT_CAP || process.env.VANI_DAILY_REQUEST_CAP || "200", 10) || 200
    );
    const next = entry.chatCount + Math.max(1, Number(amount) || 1);
    if (next > cap) {
      return { allowed: false, used: entry.chatCount, cap, remaining: 0 };
    }
    entry.chatCount = next;
    this._dailyUsage.set(key, entry);
    return { allowed: true, used: next, cap, remaining: Math.max(0, cap - next) };
  }

  async deleteUserAccount(userId) {
    const uid = String(userId || "").trim();
    if (!uid) throw new Error("Valid user_id required.");

    if (this._connected) {
      const childTables = [
        "progress_logs",
        "user_memories",
        "user_goals",
        "proactive_suggestions",
        "chat_history",
        "user_agent_configs",
      ];
      for (const table of childTables) {
        await this._rest(table, `user_id=eq.${encodeURIComponent(uid)}`, { method: "DELETE" }).catch(() => {});
      }
      await this._rest("users", `id=eq.${encodeURIComponent(uid)}`, { method: "DELETE" });
    }

    const existingUser = this._memUsers.get(uid);
    if (existingUser?.email) {
      this._memResetOtps.delete(String(existingUser.email).toLowerCase());
    }
    this._memUsers.delete(uid);
    this._memMemories.delete(uid);
    this._memGoals.delete(uid);
    this._memLogs.delete(uid);
    this._memSuggestions.delete(uid);
    this._memChats.delete(uid);
    this._memConfigs.delete(uid);
    for (const key of Array.from(this._dailyUsage.keys())) {
      if (key.startsWith(`${uid}:`)) this._dailyUsage.delete(key);
    }
    return { deleted: true, userId: uid };
  }

  // -------------------------------------------------------------------------
  // Theme 7 Requirement 1 & 3: Long-Term Memory CRUD (strictly scoped by user_id)
  // -------------------------------------------------------------------------
  async listMemories(userId, category = "") {
    const uid = String(userId || "").trim();
    if (!uid) return [];
    const catFilter = category && VALID_MEMORY_CATEGORIES.has(String(category).toLowerCase())
      ? String(category).toLowerCase()
      : "";

    if (this._connected) {
      let query = `user_id=eq.${encodeURIComponent(uid)}&select=*&order=updated_at.desc&limit=100`;
      if (catFilter) query += `&category=eq.${encodeURIComponent(catFilter)}`;
      const rows = await this._rest("user_memories", query);
      return Array.isArray(rows) ? rows : [];
    }

    const items = this._bucket(this._memMemories, uid)
      .filter((m) => !catFilter || m.category === catFilter)
      .slice()
      .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    return items;
  }

  async createMemory(userId, { category = "fact", content = "", importance = 3 } = {}) {
    const uid = String(userId || "").trim();
    const cleanContent = String(content || "").trim();
    if (!uid || !cleanContent) throw new Error("Memory content cannot be empty.");
    const normCat = normalizeCategory(category);
    const imp = Math.max(1, Math.min(5, parseInt(importance, 10) || 3));

    if (this._connected) {
      const rows = await this._rest("user_memories", "", {
        method: "POST",
        body: {
          user_id: uid,
          category: normCat,
          content: cleanContent,
          importance: imp,
          updated_at: new Date().toISOString(),
        },
        prefer: "return=representation",
      });
      return Array.isArray(rows) ? rows[0] : rows;
    }

    const bucket = this._bucket(this._memMemories, uid);
    const item = {
      id: crypto.randomUUID(),
      user_id: uid,
      category: normCat,
      content: cleanContent,
      importance: imp,
      updated_at: new Date().toISOString(),
    };
    bucket.push(item);
    return item;
  }

  async updateMemory(userId, memoryId, patch = {}) {
    const uid = String(userId || "").trim();
    const mid = String(memoryId || "").trim();
    if (!uid || !mid) return null;

    const updates = { updated_at: new Date().toISOString() };
    if (patch.content !== undefined) {
      const txt = String(patch.content).trim();
      if (!txt) throw new Error("Memory content cannot be empty.");
      updates.content = txt;
    }
    if (patch.category !== undefined) {
      updates.category = normalizeCategory(patch.category);
    }
    if (patch.importance !== undefined) {
      updates.importance = Math.max(1, Math.min(5, parseInt(patch.importance, 10) || 3));
    }

    if (this._connected) {
      const rows = await this._rest(
        "user_memories",
        `id=eq.${encodeURIComponent(mid)}&user_id=eq.${encodeURIComponent(uid)}`,
        { method: "PATCH", body: updates, prefer: "return=representation" }
      );
      return Array.isArray(rows) && rows[0] ? rows[0] : null;
    }

    const bucket = this._bucket(this._memMemories, uid);
    const idx = bucket.findIndex((m) => m.id === mid && m.user_id === uid);
    if (idx === -1) return null;
    bucket[idx] = { ...bucket[idx], ...updates };
    return bucket[idx];
  }

  async deleteMemory(userId, memoryId) {
    const uid = String(userId || "").trim();
    const mid = String(memoryId || "").trim();
    if (!uid || !mid) return false;

    if (this._connected) {
      const rows = await this._rest(
        "user_memories",
        `id=eq.${encodeURIComponent(mid)}&user_id=eq.${encodeURIComponent(uid)}`,
        { method: "DELETE", prefer: "return=representation" }
      );
      return Array.isArray(rows) && rows.length > 0;
    }

    const bucket = this._bucket(this._memMemories, uid);
    const idx = bucket.findIndex((m) => m.id === mid && m.user_id === uid);
    if (idx === -1) return false;
    bucket.splice(idx, 1);
    return true;
  }

  extractExplicitRememberRequest(userText = "") {
    const txt = String(userText || "").trim();
    if (!txt || txt.length < 8) return null;
    if (/^(?:do\s+you\s+remember|can\s+you\s+recall|what\s+did\s+i|remember\s+(?:when|what|how|why)\b)/i.test(txt) && txt.includes("?")) {
      return null;
    }
    const m = txt.match(
      /^(?:please\s+|hey\s+vani[,:\s]+|vani[,:\s]+|can\s+you\s+)?(?:remember(?:\s+(?:that|this))?|don'?t\s+forget(?:\s+(?:that|this))?|do\s+not\s+forget(?:\s+(?:that|this))?|save\s+(?:this\s+)?(?:to|in)\s+(?:your\s+|permanent\s+)?memory|keep\s+in\s+mind(?:\s+(?:that|this))?|note\s+that)\s*[:,\-–—]?\s*(.+)$/i
    );
    if (!m || !m[1]) return null;
    const extracted = m[1].trim().replace(/^["']|["']$/g, "").trim();
    if (extracted.length < 3) return null;
    let category = "fact";
    if (/\b(?:goal|aim|target|want to achieve|preparing for)\b/i.test(extracted)) category = "goal";
    else if (/\b(?:prefer|like|love|favorite|hate|always)\b/i.test(extracted)) category = "preference";
    else if (/\b(?:habit|routine|every\s+(?:day|morning|night))\b/i.test(extracted)) category = "habit";
    return { category, content: extracted.slice(0, 320), importance: 5 };
  }

  // Automatic memory extractor from conversation turns
  async extractAndStoreUserMemories(userId, userText = "") {
    const uid = String(userId || "").trim();
    const txt = String(userText || "").trim();
    if (!uid || txt.length < 8) return { saved: [], explicitSaved: [] };

    const explicit = this.extractExplicitRememberRequest(txt);
    const candidates = [];
    if (explicit) {
      candidates.push({ ...explicit, isExplicit: true });
    } else if (/\b(?:my goal is|i want to achieve|i aim to|preparing for|working towards|target is)\b/i.test(txt)) {
      candidates.push({ category: "goal", content: txt.slice(0, 260), importance: 5 });
    } else if (/\b(?:i prefer|i love|i really like|my favorite|i hate|please always)\b/i.test(txt)) {
      candidates.push({ category: "preference", content: txt.slice(0, 240), importance: 4 });
    } else if (/\b(?:every morning|every night|daily i|my habit|my routine|every day i)\b/i.test(txt)) {
      candidates.push({ category: "habit", content: txt.slice(0, 240), importance: 4 });
    } else if (/\b(?:finished|completed|solved|hit my|logged|progress on)\b/i.test(txt)) {
      candidates.push({ category: "progress", content: txt.slice(0, 240), importance: 4 });
    }

    if (!candidates.length) return { saved: [], explicitSaved: [] };
    const existing = await this.listMemories(uid);
    const existingByLower = new Map(existing.map((e) => [e.content.toLowerCase(), e]));
    const saved = [];
    const explicitSaved = [];
    for (const cand of candidates) {
      const existingRow = existingByLower.get(cand.content.toLowerCase());
      if (existingRow) {
        if (cand.isExplicit) explicitSaved.push(existingRow);
        continue;
      }
      try {
        const created = await this.createMemory(uid, cand);
        if (created) {
          saved.push(created);
          if (cand.isExplicit) explicitSaved.push(created);
        }
      } catch {}
    }
    return { saved, explicitSaved };
  }

  // -------------------------------------------------------------------------
  // Theme 7 Requirement 5: Goals & Progress Tracking (strictly scoped by user_id)
  // -------------------------------------------------------------------------
  async listGoals(userId) {
    const uid = String(userId || "").trim();
    if (!uid) return [];
    if (this._connected) {
      const [goals, logs] = await Promise.all([
        this._rest("user_goals", `user_id=eq.${encodeURIComponent(uid)}&select=*&order=updated_at.desc`),
        this._rest("progress_logs", `user_id=eq.${encodeURIComponent(uid)}&select=*&order=created_at.desc&limit=100`),
      ]);
      const logsByGoal = new Map();
      for (const l of Array.isArray(logs) ? logs : []) {
        if (!logsByGoal.has(l.goal_id)) logsByGoal.set(l.goal_id, []);
        logsByGoal.get(l.goal_id).push(l);
      }
      return (Array.isArray(goals) ? goals : []).map((g) => ({
        ...g,
        logs: (logsByGoal.get(g.id) || []).slice(0, 10),
      }));
    }

    const goals = this._bucket(this._memGoals, uid)
      .slice()
      .sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
    const logs = this._bucket(this._memLogs, uid);
    return goals.map((g) => ({
      ...g,
      logs: logs
        .filter((l) => l.goal_id === g.id && l.user_id === uid)
        .slice()
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .slice(0, 10),
    }));
  }

  async getGoal(userId, goalId) {
    const goals = await this.listGoals(userId);
    return goals.find((g) => g.id === goalId) || null;
  }

  async createGoal(userId, { title, domain = "study", target_date = null, current_plan = "" } = {}) {
    const uid = String(userId || "").trim();
    const cleanTitle = String(title || "").trim();
    if (!uid || !cleanTitle) throw new Error("Goal title is required.");
    const dom = normalizeDomain(domain);
    const defaultPlan =
      String(current_plan || "").trim() ||
      `Break '${cleanTitle}' into 25-minute focused milestones 4 times this week and log daily progress.`;

    if (this._connected) {
      const rows = await this._rest("user_goals", "", {
        method: "POST",
        body: {
          user_id: uid,
          title: cleanTitle,
          domain: dom,
          target_date: target_date || null,
          current_plan: defaultPlan,
          progress_percent: 0,
          status: "active",
          updated_at: new Date().toISOString(),
        },
        prefer: "return=representation",
      });
      const goal = Array.isArray(rows) ? rows[0] : rows;
      return { ...goal, logs: [] };
    }

    const goal = {
      id: crypto.randomUUID(),
      user_id: uid,
      title: cleanTitle,
      domain: dom,
      target_date: target_date || null,
      current_plan: defaultPlan,
      progress_percent: 0,
      status: "active",
      updated_at: new Date().toISOString(),
    };
    this._bucket(this._memGoals, uid).push(goal);
    return { ...goal, logs: [] };
  }

  async logGoalProgress(userId, goalId, { note = "", delta_percent = 10, mood = "study", adapted_plan = "" } = {}) {
    const uid = String(userId || "").trim();
    const gid = String(goalId || "").trim();
    const existing = await this.getGoal(uid, gid);
    if (!existing) return null;

    const delta = parseInt(delta_percent, 10) || 0;
    const newProgress = Math.max(0, Math.min(100, Number(existing.progress_percent || 0) + delta));
    const newStatus = newProgress >= 100 ? "completed" : "active";
    const cleanNote = String(note || "").trim() || `Progress update (${delta >= 0 ? "+" : ""}${delta}%)`;
    const nextPlan = String(adapted_plan || existing.current_plan || "").trim();

    let createdLog;
    if (this._connected) {
      const logRows = await this._rest("progress_logs", "", {
        method: "POST",
        body: {
          user_id: uid,
          goal_id: gid,
          note: cleanNote,
          delta_percent: delta,
          mood: String(mood || "study"),
        },
        prefer: "return=representation",
      });
      createdLog = Array.isArray(logRows) ? logRows[0] : logRows;

      await this._rest(
        "user_goals",
        `id=eq.${encodeURIComponent(gid)}&user_id=eq.${encodeURIComponent(uid)}`,
        {
          method: "PATCH",
          body: {
            progress_percent: newProgress,
            status: newStatus,
            current_plan: nextPlan,
            updated_at: new Date().toISOString(),
          },
        }
      );
    } else {
      createdLog = {
        id: crypto.randomUUID(),
        user_id: uid,
        goal_id: gid,
        note: cleanNote,
        delta_percent: delta,
        mood: String(mood || "study"),
        created_at: new Date().toISOString(),
      };
      this._bucket(this._memLogs, uid).push(createdLog);
      const goals = this._bucket(this._memGoals, uid);
      const gIdx = goals.findIndex((g) => g.id === gid && g.user_id === uid);
      if (gIdx !== -1) {
        goals[gIdx] = {
          ...goals[gIdx],
          progress_percent: newProgress,
          status: newStatus,
          current_plan: nextPlan,
          updated_at: new Date().toISOString(),
        };
      }
    }

    const updatedGoal = await this.getGoal(uid, gid);
    return { goal: updatedGoal, log: createdLog };
  }

  async updateGoalPlan(userId, goalId, currentPlan) {
    const uid = String(userId || "").trim();
    const gid = String(goalId || "").trim();
    const planText = String(currentPlan || "").trim();
    if (!uid || !gid || !planText) return null;

    if (this._connected) {
      const rows = await this._rest(
        "user_goals",
        `id=eq.${encodeURIComponent(gid)}&user_id=eq.${encodeURIComponent(uid)}`,
        {
          method: "PATCH",
          body: { current_plan: planText, updated_at: new Date().toISOString() },
          prefer: "return=representation",
        }
      );
      return Array.isArray(rows) && rows[0] ? rows[0] : null;
    }

    const goals = this._bucket(this._memGoals, uid);
    const idx = goals.findIndex((g) => g.id === gid && g.user_id === uid);
    if (idx === -1) return null;
    goals[idx] = { ...goals[idx], current_plan: planText, updated_at: new Date().toISOString() };
    return goals[idx];
  }

  async deleteGoal(userId, goalId) {
    const uid = String(userId || "").trim();
    const gid = String(goalId || "").trim();
    if (!uid || !gid) return false;

    if (this._connected) {
      const rows = await this._rest(
        "user_goals",
        `id=eq.${encodeURIComponent(gid)}&user_id=eq.${encodeURIComponent(uid)}`,
        { method: "DELETE", prefer: "return=representation" }
      );
      return Array.isArray(rows) && rows.length > 0;
    }

    const goals = this._bucket(this._memGoals, uid);
    const idx = goals.findIndex((g) => g.id === gid && g.user_id === uid);
    if (idx === -1) return false;
    goals.splice(idx, 1);
    return true;
  }

  // -------------------------------------------------------------------------
  // Theme 7 Requirement 4: Proactive Suggestions (Daily Plans, Reminders, Adaptations)
  // -------------------------------------------------------------------------
  async listProactiveSuggestions(userId) {
    const uid = String(userId || "").trim();
    if (!uid) return [];
    if (this._connected) {
      const rows = await this._rest(
        "proactive_suggestions",
        `user_id=eq.${encodeURIComponent(uid)}&select=*&order=created_at.desc&limit=20`
      );
      return Array.isArray(rows) ? rows : [];
    }
    return this._bucket(this._memSuggestions, uid)
      .slice()
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  }

  async createProactiveSuggestion(userId, { title, message, suggestion_type = "daily_plan" } = {}) {
    const uid = String(userId || "").trim();
    const cleanTitle = String(title || "").trim();
    const cleanMsg = String(message || "").trim();
    if (!uid || !cleanTitle || !cleanMsg) throw new Error("Suggestion title and message required.");
    const sType = ["daily_plan", "reminder", "adaptation"].includes(suggestion_type)
      ? suggestion_type
      : "daily_plan";

    if (this._connected) {
      const rows = await this._rest("proactive_suggestions", "", {
        method: "POST",
        body: {
          user_id: uid,
          title: cleanTitle,
          message: cleanMsg,
          suggestion_type: sType,
          status: "pending",
        },
        prefer: "return=representation",
      });
      return Array.isArray(rows) ? rows[0] : rows;
    }

    const item = {
      id: crypto.randomUUID(),
      user_id: uid,
      title: cleanTitle,
      message: cleanMsg,
      suggestion_type: sType,
      status: "pending",
      created_at: new Date().toISOString(),
    };
    this._bucket(this._memSuggestions, uid).push(item);
    return item;
  }

  async generateProactiveSuggestions(userId, { force = false } = {}) {
    const uid = String(userId || "").trim();
    const existing = await this.listProactiveSuggestions(uid);
    const pending = existing.filter((s) => s.status === "pending");
    if (pending.length > 0 && !force) return existing;

    const [goals, memories] = await Promise.all([this.listGoals(uid), this.listMemories(uid)]);
    const activeGoals = goals.filter((g) => g.status !== "completed");
    const hour = new Date().getHours();
    const timeLabel = hour < 12 ? "Morning" : hour < 17 ? "Afternoon" : "Evening";

    if (activeGoals.length > 0) {
      const topGoal = activeGoals[0];
      const msg = topGoal.progress_percent < 30
        ? `${timeLabel} check-in: Spend 20 focused minutes on '${topGoal.title}' (${topGoal.progress_percent}% done). ${topGoal.current_plan || ""}`
        : `Keep your momentum on '${topGoal.title}' (${topGoal.progress_percent}% complete)! Next focus step: ${topGoal.current_plan || "Log today's milestone."}`;
      await this.createProactiveSuggestion(uid, {
        title: `${timeLabel} Plan: ${topGoal.title}`,
        message: msg.trim(),
        suggestion_type: "daily_plan",
      });
    } else if (memories.length > 0 && force) {
      const mem = memories[0];
      await this.createProactiveSuggestion(uid, {
        title: `${timeLabel} Personal Check-in`,
        message: `Based on what you shared earlier (${mem.content.slice(0, 90)}), want to turn this into a tracked goal with daily steps?`,
        suggestion_type: "reminder",
      });
    } else {
      // Do not auto-inject generic "Morning Starter Plan" cards when no goals exist
      return existing;
    }

    return this.listProactiveSuggestions(uid);
  }

  async respondToSuggestion(userId, suggestionId, action = "accepted") {
    const uid = String(userId || "").trim();
    const sid = String(suggestionId || "").trim();
    const status = action === "dismiss" || action === "dismissed" ? "dismissed" : "accepted";
    if (!VALID_SUGGESTION_STATUS.has(status)) return null;

    if (this._connected) {
      const rows = await this._rest(
        "proactive_suggestions",
        `id=eq.${encodeURIComponent(sid)}&user_id=eq.${encodeURIComponent(uid)}`,
        {
          method: "PATCH",
          body: { status },
          prefer: "return=representation",
        }
      );
      return Array.isArray(rows) && rows[0] ? rows[0] : null;
    }

    const bucket = this._bucket(this._memSuggestions, uid);
    const idx = bucket.findIndex((s) => s.id === sid && s.user_id === uid);
    if (idx === -1) return null;
    bucket[idx] = { ...bucket[idx], status };
    return bucket[idx];
  }

  // -------------------------------------------------------------------------
  // Per-User Onboarding & Agent Configuration (strictly scoped by user_id)
  // -------------------------------------------------------------------------
  _normalizeStoredConfigRow(row, userId, email = "") {
    const defaults = buildDefaultUserConfig(userId, email);
    if (!row || typeof row !== "object") return defaults;
    const modes = Array.isArray(row.custom_modes) && row.custom_modes.length
      ? row.custom_modes
      : defaults.custom_modes;
    const apps = Array.isArray(row.quick_apps)
      ? row.quick_apps
      : defaults.quick_apps;
    return {
      id: row.id || null,
      user_id: String(row.user_id || userId).trim(),
      email: String(row.email || email || "").trim().toLowerCase(),
      onboarding_completed: Boolean(row.onboarding_completed),
      agent_name: String(row.agent_name || defaults.agent_name).trim() || DEFAULT_AGENT_NAME,
      user_nickname: String(row.user_nickname || "").trim(),
      tone_prompt: String(row.tone_prompt || defaults.tone_prompt).trim() || DEFAULT_TONE_PROMPT,
      custom_modes: cloneJsonList(modes),
      quick_apps: cloneJsonList(apps),
      updated_at: row.updated_at || defaults.updated_at,
    };
  }

  async ensureUserConfigExists(userId, email = "") {
    const uid = String(userId || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!uid) return buildDefaultUserConfig("", cleanEmail);

    if (this._connected) {
      const rows = await this._rest(
        "user_agent_configs",
        `user_id=eq.${encodeURIComponent(uid)}&select=*&limit=1`
      ).catch(() => []);
      if (Array.isArray(rows) && rows[0]) {
        return this._normalizeStoredConfigRow(rows[0], uid, cleanEmail);
      }
      const defaults = buildDefaultUserConfig(uid, cleanEmail);
      const inserted = await this._rest("user_agent_configs", "on_conflict=user_id", {
        method: "POST",
        body: {
          user_id: uid,
          email: cleanEmail,
          onboarding_completed: false,
          agent_name: defaults.agent_name,
          user_nickname: defaults.user_nickname,
          tone_prompt: defaults.tone_prompt,
          custom_modes: defaults.custom_modes,
          quick_apps: defaults.quick_apps,
          updated_at: new Date().toISOString(),
        },
        prefer: "resolution=ignore-duplicates,return=representation",
      }).catch(() => []);
      if (Array.isArray(inserted) && inserted[0]) {
        return this._normalizeStoredConfigRow(inserted[0], uid, cleanEmail);
      }
      return defaults;
    }

    if (!this._memConfigs.has(uid)) {
      const defaults = buildDefaultUserConfig(uid, cleanEmail);
      this._memConfigs.set(uid, {
        id: crypto.randomUUID(),
        ...defaults,
        onboarding_completed: false,
      });
    }
    return this._normalizeStoredConfigRow(this._memConfigs.get(uid), uid, cleanEmail);
  }

  async getUserConfig(userId, email = "") {
    const uid = String(userId || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!uid) return buildDefaultUserConfig("", cleanEmail);

    if (this._connected) {
      const rows = await this._rest(
        "user_agent_configs",
        `user_id=eq.${encodeURIComponent(uid)}&select=*&limit=1`
      );
      if (Array.isArray(rows) && rows[0]) {
        return this._normalizeStoredConfigRow(rows[0], uid, cleanEmail);
      }
      return buildDefaultUserConfig(uid, cleanEmail);
    }

    const stored = this._memConfigs.get(uid);
    return stored ? this._normalizeStoredConfigRow(stored, uid, cleanEmail) : buildDefaultUserConfig(uid, cleanEmail);
  }

  async upsertUserConfig(userId, email = "", patch = {}, { markOnboardingComplete = true } = {}) {
    const uid = String(userId || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!uid) throw new Error("Valid user_id required.");

    const existing = await this.getUserConfig(uid, cleanEmail);
    const sanitized = sanitizeUserConfigPatch(patch, existing);
    const onboardingCompleted = markOnboardingComplete
      ? true
      : Boolean(patch.onboarding_completed !== undefined ? patch.onboarding_completed : existing.onboarding_completed);

    const record = {
      user_id: uid,
      email: cleanEmail || existing.email || "",
      onboarding_completed: onboardingCompleted,
      agent_name: sanitized.agent_name,
      user_nickname: sanitized.user_nickname,
      tone_prompt: sanitized.tone_prompt,
      custom_modes: sanitized.custom_modes,
      quick_apps: sanitized.quick_apps,
      updated_at: new Date().toISOString(),
    };

    if (this._connected) {
      const rows = await this._rest("user_agent_configs", "on_conflict=user_id", {
        method: "POST",
        body: record,
        prefer: "resolution=merge-duplicates,return=representation",
      });
      if (Array.isArray(rows) && rows[0]) {
        return this._normalizeStoredConfigRow(rows[0], uid, cleanEmail);
      }
      return this.getUserConfig(uid, cleanEmail);
    }

    const memRow = { id: existing.id || crypto.randomUUID(), ...record };
    this._memConfigs.set(uid, memRow);
    return this._normalizeStoredConfigRow(memRow, uid, cleanEmail);
  }

  async resetUserConfig(userId, email = "", { reopenOnboarding = false } = {}) {
    const uid = String(userId || "").trim();
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!uid) throw new Error("Valid user_id required.");
    const defaults = buildDefaultUserConfig(uid, cleanEmail);
    return this.upsertUserConfig(
      uid,
      cleanEmail,
      {
        agent_name: defaults.agent_name,
        user_nickname: defaults.user_nickname,
        tone_prompt: defaults.tone_prompt,
        custom_modes: defaults.custom_modes,
        quick_apps: defaults.quick_apps,
        onboarding_completed: !reopenOnboarding,
      },
      { markOnboardingComplete: !reopenOnboarding }
    );
  }

  // -------------------------------------------------------------------------
  // Chat History & Personalized Context (Theme 7 Requirement 2)
  // -------------------------------------------------------------------------
  async logChatTurn(userId, mood = "study", role = "user", content = "") {
    const uid = String(userId || "").trim();
    const txt = String(content || "").trim();
    if (!uid || !txt) return null;
    const cleanMood = normalizeChatChannel(mood);
    const cleanRole = role === "assistant" ? "assistant" : "user";

    if (this._connected) {
      return this._rest("chat_history", "", {
        method: "POST",
        body: { user_id: uid, mood: cleanMood, role: cleanRole, content: txt },
      }).catch(() => null);
    }

    const item = {
      id: crypto.randomUUID(),
      user_id: uid,
      mood: cleanMood,
      role: cleanRole,
      content: txt,
      created_at: new Date().toISOString(),
    };
    this._bucket(this._memChats, uid).push(item);
    return item;
  }

  async getRecentChatHistory(userId, mood = "study", limit = 20) {
    const uid = String(userId || "").trim();
    const cleanMood = normalizeChatChannel(mood);
    const lim = Math.max(1, Math.min(50, Number(limit) || 20));
    if (!uid) return [];

    if (this._connected) {
      const rows = await this._rest(
        "chat_history",
        `user_id=eq.${encodeURIComponent(uid)}&mood=eq.${encodeURIComponent(cleanMood)}&select=*&order=created_at.desc&limit=${lim}`
      ).catch(() => []);
      return Array.isArray(rows) ? rows.slice().reverse() : [];
    }

    return this._bucket(this._memChats, uid)
      .filter((c) => c.mood === cleanMood)
      .slice(-lim);
  }

  async getPersonalizedAgentContext(userId, userProfile = {}, userConfig = null) {
    const uid = String(userId || "").trim();
    const [memories, goals, suggestions, cfg] = await Promise.all([
      this.listMemories(uid),
      this.listGoals(uid),
      this.listProactiveSuggestions(uid),
      userConfig ? Promise.resolve(userConfig) : this.getUserConfig(uid, userProfile.email),
    ]);

    const preferredName = String(cfg?.user_nickname || "").trim() || userProfile.name || "Friend";
    const lines = [
      "\n=== [USER PERSONAL PROFILE & LONG-TERM AGENT CONTEXT] ===",
      `- Preferred Name / Nickname: ${preferredName}`,
      `- Current Local Date & Time: ${new Date().toLocaleString("en-US", {
        weekday: "long",
        day: "2-digit",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })}`,
    ];

    if (memories.length > 0) {
      const sorted = memories
        .slice()
        .sort((a, b) => (Number(b.importance || 3) - Number(a.importance || 3)) || String(b.updated_at).localeCompare(String(a.updated_at)));
      lines.push("\n[REMEMBERED GOALS, PREFERENCES, HABITS & PROGRESS]");
      for (const m of sorted.slice(0, 25)) {
        lines.push(`- (${m.category}) ${m.content}`);
      }
    }

    if (goals.length > 0) {
      lines.push("\n[ACTIVE GOALS & ADAPTIVE ACTION PLANS]");
      for (const g of goals.slice(0, 6)) {
        lines.push(`- [${g.domain}] ${g.title} (${g.progress_percent}% complete, status: ${g.status}) | Plan: ${g.current_plan}`);
        if (Array.isArray(g.logs) && g.logs.length > 0) {
          const latest = g.logs[0];
          lines.push(`  Latest log: "${latest.note}" (${latest.delta_percent >= 0 ? "+" : ""}${latest.delta_percent}%)`);
        }
      }
    }

    const pendingSuggestions = suggestions.filter((s) => s.status === "pending").slice(0, 3);
    if (pendingSuggestions.length > 0) {
      lines.push("\n[PENDING PROACTIVE SUGGESTIONS]");
      for (const s of pendingSuggestions) {
        lines.push(`- ${s.title}: ${s.message}`);
      }
    }

    lines.push("- Use these memories and goals naturally to personalize plans and responses without robotic phrasing like 'according to my database'.");
    lines.push("==============================================================\n");
    return lines.join("\n");
  }
}

module.exports = new CloudMemoryStore();
module.exports.CloudMemoryStore = CloudMemoryStore;
module.exports.normalizeCategory = normalizeCategory;
module.exports.normalizeDomain = normalizeDomain;
module.exports.normalizeChatChannel = normalizeChatChannel;
module.exports.DEFAULT_CUSTOM_MODES = DEFAULT_CUSTOM_MODES;
module.exports.DEFAULT_QUICK_APPS = DEFAULT_QUICK_APPS;
module.exports.buildDefaultUserConfig = buildDefaultUserConfig;
module.exports.sanitizeUserConfigPatch = sanitizeUserConfigPatch;
