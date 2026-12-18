const crypto = require("crypto");
require("./env");

const VALID_MEMORY_CATEGORIES = new Set(["goal", "preference", "habit", "fact", "progress"]);
const VALID_GOAL_DOMAINS = new Set(["study", "career", "fitness", "finance", "productivity"]);
const VALID_SUGGESTION_STATUS = new Set(["pending", "accepted", "dismissed"]);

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
    this.key = (process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_KEY || "").trim();
    const forceOffline = String(process.env.VANI_CLOUD_MEMORY_OFFLINE || "").trim() === "1";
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
      Authorization: `Bearer ${this.key}`,
      "Content-Type": "application/json",
    };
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
      throw new Error(`Supabase HTTP ${res.status}: ${txt.slice(0, 180)}`);
    }
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }

  // -------------------------------------------------------------------------
  // Users
  // -------------------------------------------------------------------------
  async upsertGoogleUser({ google_sub, email, name, avatar_url }) {
    const cleanEmail = String(email || "").trim().toLowerCase();
    const cleanSub = String(google_sub || "").trim();
    if (!cleanSub || !cleanEmail) throw new Error("Valid Google sub and email required.");

    if (this._connected) {
      const rows = await this._rest("users", "on_conflict=google_sub", {
        method: "POST",
        body: {
          google_sub: cleanSub,
          email: cleanEmail,
          name: String(name || "").trim(),
          avatar_url: String(avatar_url || "").trim(),
        },
        prefer: "resolution=merge-duplicates,return=representation",
      });
      if (Array.isArray(rows) && rows[0]) return rows[0];
      const existing = await this._rest("users", `google_sub=eq.${encodeURIComponent(cleanSub)}&limit=1`);
      if (Array.isArray(existing) && existing[0]) return existing[0];
    }

    for (const u of this._memUsers.values()) {
      if (u.google_sub === cleanSub || u.email === cleanEmail) {
        u.name = String(name || u.name);
        u.avatar_url = String(avatar_url || u.avatar_url);
        return u;
      }
    }
    const created = {
      id: crypto.randomUUID(),
      google_sub: cleanSub,
      email: cleanEmail,
      name: String(name || "").trim(),
      avatar_url: String(avatar_url || "").trim(),
      created_at: new Date().toISOString(),
    };
    this._memUsers.set(created.id, created);
    return created;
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

  // Automatic memory extractor from conversation turns
  async extractAndStoreUserMemories(userId, userText = "") {
    const uid = String(userId || "").trim();
    const txt = String(userText || "").trim();
    if (!uid || txt.length < 10) return [];

    const candidates = [];
    if (/\b(?:my goal is|i want to achieve|i aim to|preparing for|working towards|target is)\b/i.test(txt)) {
      candidates.push({ category: "goal", content: txt.slice(0, 260), importance: 5 });
    } else if (/\b(?:i prefer|i love|i really like|my favorite|i hate|please always)\b/i.test(txt)) {
      candidates.push({ category: "preference", content: txt.slice(0, 240), importance: 4 });
    } else if (/\b(?:every morning|every night|daily i|my habit|my routine|every day i)\b/i.test(txt)) {
      candidates.push({ category: "habit", content: txt.slice(0, 240), importance: 4 });
    } else if (/\b(?:finished|completed|solved|hit my|logged|progress on)\b/i.test(txt)) {
      candidates.push({ category: "progress", content: txt.slice(0, 240), importance: 4 });
    }

    if (!candidates.length) return [];
    const existing = await this.listMemories(uid);
    const existingLower = new Set(existing.map((e) => e.content.toLowerCase()));
    const saved = [];
    for (const cand of candidates) {
      if (!existingLower.has(cand.content.toLowerCase())) {
        try {
          const created = await this.createMemory(uid, cand);
          if (created) saved.push(created);
        } catch {}
      }
    }
    return saved;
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
    } else if (memories.length > 0) {
      const mem = memories[0];
      await this.createProactiveSuggestion(uid, {
        title: `${timeLabel} Personal Check-in`,
        message: `Based on what you shared earlier (${mem.content.slice(0, 90)}), want to turn this into a tracked goal with daily steps?`,
        suggestion_type: "reminder",
      });
    } else {
      await this.createProactiveSuggestion(uid, {
        title: `${timeLabel} Starter Plan`,
        message: "Add one Study, Career, Fitness, or Productivity goal in Goals & Progress so I can build an adaptive daily roadmap for you.",
        suggestion_type: "daily_plan",
      });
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
  // Chat History & Personalized Context (Theme 7 Requirement 2)
  // -------------------------------------------------------------------------
  async logChatTurn(userId, mood = "study", role = "user", content = "") {
    const uid = String(userId || "").trim();
    const txt = String(content || "").trim();
    if (!uid || !txt) return null;
    const cleanMood = mood === "partner" ? "partner" : "study";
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
    const cleanMood = mood === "partner" ? "partner" : "study";
    const lim = Math.max(1, Math.min(50, Number(limit) || 20));
    if (!uid) return [];

    if (this._connected) {
      const rows = await this._rest(
        "chat_history",
        `user_id=eq.${encodeURIComponent(uid)}&mood=eq.${cleanMood}&select=*&order=created_at.desc&limit=${lim}`
      ).catch(() => []);
      return Array.isArray(rows) ? rows.slice().reverse() : [];
    }

    return this._bucket(this._memChats, uid)
      .filter((c) => c.mood === cleanMood)
      .slice(-lim);
  }

  async getPersonalizedAgentContext(userId, userProfile = {}) {
    const uid = String(userId || "").trim();
    const [memories, goals, suggestions] = await Promise.all([
      this.listMemories(uid),
      this.listGoals(uid),
      this.listProactiveSuggestions(uid),
    ]);

    const lines = [
      "\n=== [USER PERSONAL PROFILE & LONG-TERM AGENT CONTEXT] ===",
      `- User Name: ${userProfile.name || "Friend"}`,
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
      lines.push("\n[REMEMBERED GOALS, PREFERENCES, HABITS & PROGRESS]");
      for (const m of memories.slice(0, 12)) {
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
