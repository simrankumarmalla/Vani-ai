const { redactSecrets } = require("./env");

const WEB_QUICK_APPS = [
  { id: "nxtwave", name: "NxtWave", url: "https://learning.ccbp.in/", aliases: ["nxtwave", "nxt wave", "ccbp", "learning portal"] },
  { id: "youtube", name: "YouTube", url: "https://www.youtube.com", aliases: ["youtube", "yt"] },
  { id: "spotify", name: "Spotify", url: "https://open.spotify.com", aliases: ["spotify", "spotify web"] },
  { id: "whatsapp", name: "WhatsApp", url: "https://web.whatsapp.com", aliases: ["whatsapp", "whats app", "wa"] },
  { id: "gmail", name: "Gmail", url: "https://mail.google.com", aliases: ["gmail", "mail", "email"] },
  { id: "github", name: "GitHub", url: "https://github.com", aliases: ["github", "git hub", "gh"] },
  { id: "linkedin", name: "LinkedIn", url: "https://www.linkedin.com", aliases: ["linkedin", "linked in"] },
  { id: "instagram", name: "Instagram", url: "https://www.instagram.com", aliases: ["instagram", "insta", "ig"] },
  { id: "google", name: "Google Search", url: "https://www.google.com", aliases: ["google", "chrome", "google chrome", "edge", "brave", "browser"] },
  { id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com", aliases: ["chatgpt", "chat gpt"] },
  { id: "drive", name: "Google Drive", url: "https://drive.google.com", aliases: ["google drive", "drive"] },
  { id: "docs", name: "Google Docs", url: "https://docs.google.com", aliases: ["google docs", "docs"] },
  { id: "calendar", name: "Google Calendar", url: "https://calendar.google.com", aliases: ["google calendar", "calendar"] },
  { id: "maps", name: "Google Maps", url: "https://maps.google.com", aliases: ["google maps", "maps"] },
  { id: "calculator", name: "Calculator", url: "https://www.google.com/search?q=calculator", aliases: ["calculator", "calc"] },
  { id: "weather", name: "Weather", url: "https://www.google.com/search?q=weather", aliases: ["weather"] },
  { id: "speedtest", name: "Speedtest", url: "https://www.speedtest.net", aliases: ["speedtest", "speed test"] },
  { id: "leetcode", name: "LeetCode", url: "https://leetcode.com", aliases: ["leetcode", "leet code", "lc"] },
  { id: "vscode", name: "VS Code Web", url: "https://vscode.dev", aliases: ["vscode", "vs code", "code", "code editor"] },
  { id: "todo", name: "Google Tasks", url: "https://tasks.google.com", aliases: ["todo", "to do", "tasks"] },
  { id: "notes", name: "Google Keep", url: "https://keep.google.com", aliases: ["notepad", "notes", "keep", "google keep"] },
];

const BATCH_QUICK_APPS_RE =
  /(?:^|\b)(?:open|launch|start|run)\s+(?:(?:all\s+(?:of\s+)?(?:the\s+|my\s+)?(?:quick\s+)?apps?(?:\s+(?:and\s+websites?|in\s+(?:the\s+)?quick\s+apps))?)|(?:everything(?:\s+in\s+(?:the\s+)?quick\s+apps)?)|(?:apps?\s+(?:t|tea)))(?:\s+(?:for\s+me|please|right\s+now|now))?[.!?]*$/i;

function stripAppFillers(raw = "") {
  return String(raw || "")
    .toLowerCase()
    .replace(/[.!?,;:]+$/g, "")
    .replace(/\b(?:please|tuin|vani|hey|hi|the|my|a|an|app|application|website|site|tab|page|for\s+me|right\s+now|now)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function validateSafeWebUrl(rawUrl) {
  const clean = String(rawUrl || "").trim();
  if (!clean) return "";
  try {
    const u = new URL(/^https?:\/\//i.test(clean) ? clean : `https://${clean}`);
    if (u.protocol !== "https:" && u.protocol !== "http:") return "";
    return u.toString();
  } catch {
    return "";
  }
}

function resolveQuickApp(targetQuery = "", userQuickApps = []) {
  const rawLower = String(targetQuery || "").trim().toLowerCase();
  const clean = stripAppFillers(rawLower);
  if (!clean) return null;

  const userList = Array.isArray(userQuickApps) ? userQuickApps : [];
  const normalizedUser = userList
    .map((app) => ({
      id: String(app?.id || "").trim().toLowerCase(),
      name: String(app?.name || "").trim(),
      lowName: String(app?.name || "").trim().toLowerCase(),
      url: validateSafeWebUrl(app?.url),
    }))
    .filter((a) => a.name && a.url);

  // 1. Exact match (user Quick Apps first, then built-in registry)
  for (const app of normalizedUser) {
    if (clean === app.lowName || (app.id && clean === app.id)) {
      return { id: app.id || app.lowName, name: app.name, url: app.url, source: "user" };
    }
  }
  for (const item of WEB_QUICK_APPS) {
    if (
      clean === item.id ||
      clean === item.name.toLowerCase() ||
      item.aliases.some((alias) => clean === alias)
    ) {
      return { id: item.id, name: item.name, url: item.url, source: "built-in" };
    }
  }

  // 2. Substring / alias phrase match
  for (const app of normalizedUser) {
    if (clean.includes(app.lowName) || (clean.length >= 2 && app.lowName.includes(clean))) {
      return { id: app.id || app.lowName, name: app.name, url: app.url, source: "user" };
    }
  }
  for (const item of WEB_QUICK_APPS) {
    const lowName = item.name.toLowerCase();
    if (
      clean.includes(lowName) ||
      (clean.length >= 3 && lowName.includes(clean)) ||
      item.aliases.some((alias) => alias.length >= 3 && clean.includes(alias))
    ) {
      return { id: item.id, name: item.name, url: item.url, source: "built-in" };
    }
  }

  return null;
}

function normalizeSearchBrowser(rawBrowser) {
  const clean = String(rawBrowser || "").toLowerCase().trim();
  if (clean.includes("chrome")) return "chrome";
  if (clean.includes("edge")) return "edge";
  if (clean.includes("brave")) return "brave";
  return "default";
}

function parseSearchCommand(rawPrompt) {
  const text = String(rawPrompt || "").trim().replace(/\s+/g, " ");
  if (!text) return { matched: false, query: "", browser: "default", url: "" };

  const browserToken = "(google\\s+chrome|chrome|microsoft\\s+edge|ms\\s*edge|msedge|edge|brave\\s+browser|brave|default\\s+browser|default)";
  const cleanQueryText = (q) => String(q || "").trim().replace(/[?\s]+$/, "").trim();
  const buildResult = (query, browser = "default") => ({
    matched: true,
    query,
    browser,
    url: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
  });

  let m = text.match(new RegExp(`^(?:vani[,:\\s]+)?use\\s+${browserToken}\\s+to\\s+search(?:\\s+for)?\\s+(.+)$`, "i"));
  if (m && cleanQueryText(m[2])) return buildResult(cleanQueryText(m[2]), normalizeSearchBrowser(m[1]));

  m = text.match(new RegExp(`^(?:vani[,:\\s]+)?search\\s+(?:on|in)\\s+${browserToken}\\s+(?:for\\s+)?(.+)$`, "i"));
  if (m && cleanQueryText(m[2])) return buildResult(cleanQueryText(m[2]), normalizeSearchBrowser(m[1]));

  m = text.match(new RegExp(`^(?:vani[,:\\s]+)?search(?:\\s+for)?\\s+(.+?)\\s+(?:on|in)\\s+${browserToken}[.?!]*$`, "i"));
  if (m && cleanQueryText(m[1])) return buildResult(cleanQueryText(m[1]), normalizeSearchBrowser(m[2]));

  m = text.match(new RegExp(`^(?:vani[,:\\s]+)?google(?:\\s+for)?\\s+(.+?)\\s+(?:on|in)\\s+${browserToken}[.?!]*$`, "i"));
  if (m && cleanQueryText(m[1])) return buildResult(cleanQueryText(m[1]), normalizeSearchBrowser(m[2]));

  m = text.match(/^(?:vani[,:\s]+)?google(?:\s+for)?\s+(.+)$/i);
  if (m && cleanQueryText(m[1])) return buildResult(cleanQueryText(m[1]), "default");

  m = text.match(/^(?:vani[,:\s]+)?search(?:\s+for)?\s+(.+)$/i);
  if (m && cleanQueryText(m[1])) return buildResult(cleanQueryText(m[1]), "default");

  return { matched: false, query: "", browser: "default", url: "" };
}

function parseQuickAppCommand(rawPrompt, userQuickApps = []) {
  const txt = String(rawPrompt || "").trim();
  if (!txt) return null;

  if (BATCH_QUICK_APPS_RE.test(txt)) {
    const userApps = (Array.isArray(userQuickApps) ? userQuickApps : [])
      .map((a) => ({
        name: String(a?.name || "").trim(),
        url: validateSafeWebUrl(a?.url),
      }))
      .filter((a) => a.name && a.url);
    const list = userApps.length
      ? userApps
      : WEB_QUICK_APPS.slice(0, 6).map((a) => ({ name: a.name, url: a.url }));
    return {
      kind: "batch",
      label: "all Quick Apps",
      actions: list.map((a) => ({ type: "open_url", name: a.name, url: a.url })),
    };
  }

  // Skip informational/coding questions (e.g. "how do I open a file in python?")
  if (/^\s*(?:how|why|what|when|where|which|explain|write|create)\b/i.test(txt)) {
    return null;
  }

  const ytSearch = txt.match(/(?:^|\b)(?:open|launch|start|run)\s+(?:the\s+|my\s+)?youtube\s+(?:and\s+)?search(?:\s+for)?\s+(.+)$/i);
  if (ytSearch && ytSearch[1].trim()) {
    const q = ytSearch[1].trim();
    return {
      kind: "youtube_search",
      label: `YouTube search: ${q}`,
      query: q,
      actions: [{
        type: "open_url",
        name: `YouTube: ${q}`,
        url: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
      }],
    };
  }

  const playMatch = txt.match(/^(?:(?:vani|tuin)[,:]?\s*)?(?:please\s+)?play\s+(.+?)(?:\s+on\s+(?:youtube|spotify))?[.!?]*$/i);
  if (playMatch && playMatch[1].trim()) {
    const song = playMatch[1].trim();
    const onSpotify = /\bon\s+spotify\b/i.test(txt);
    const url = onSpotify
      ? `https://open.spotify.com/search/${encodeURIComponent(song)}`
      : `https://www.youtube.com/results?search_query=${encodeURIComponent(`${song} official audio`)}`;
    return {
      kind: "play_song",
      label: song,
      query: song,
      platform: onSpotify ? "Spotify" : "YouTube",
      actions: [{
        type: "open_url",
        name: `Play ${song}`,
        url,
      }],
    };
  }

  const launchMatch = txt.match(/(?:^|[,;\s])\b(?:open|start|launch|run)\b\s+(.+?)[.!?]*$/i);
  if (!launchMatch) return null;
  const target = launchMatch[1].trim();
  const resolved = resolveQuickApp(target, userQuickApps);
  if (!resolved) return null;

  return {
    kind: "single",
    label: resolved.name,
    actions: [{ type: "open_url", name: resolved.name, url: resolved.url }],
  };
}

function formatPositiveActionReply({ kind, label, count = 0, platform = "YouTube", query = "" }, themeMood = "study") {
  const isPartner = themeMood === "partner";
  if (kind === "batch") {
    return isPartner
      ? `Haan meri jaan, maine Quick Apps ke saare ${count} apps aur websites ek-ek karke open kar diye hain!`
      : `Done! Opening all ${count} apps and websites from your Quick Apps list.`;
  }
  if (kind === "search") {
    return isPartner
      ? `Haan jaan, maine "${query}" ke liye Google search open kar diya hai!`
      : `Done! I've opened Google Search for "${query}".`;
  }
  if (kind === "youtube_search") {
    return isPartner
      ? `Haan jaan, YouTube par "${query}" search open kar diya hai!`
      : `Done! Opened YouTube search for "${query}".`;
  }
  if (kind === "play_song") {
    return isPartner
      ? `Haan meri jaan, ${platform} par "${query}" laga diya hai! Enjoy karo.`
      : `Done! Opening ${platform} to play "${query}".`;
  }
  if (isPartner && /spotify/i.test(label)) {
    return "Haan meri jaan, maine aapke liye Spotify open kar diya hai! Bataiye kaunsa gaana sunna hai?";
  }
  return isPartner
    ? `Haan meri jaan, maine aapke liye ${label} open kar diya hai!`
    : `Done! I've opened ${label} for you.`;
}

function getCurrentDatetime(timezone = "Asia/Kolkata") {
  const now = new Date();
  let tz = String(timezone || "Asia/Kolkata").trim() || "Asia/Kolkata";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(now);
  } catch {
    tz = "UTC";
  }
  const datePart = now.toLocaleDateString("en-IN", {
    timeZone: tz,
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
  const timePart = now.toLocaleTimeString("en-IN", {
    timeZone: tz,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  return `Date: ${datePart} | Time: ${timePart} (${tz})`;
}

async function wikiAndDdgFallback(query) {
  const snippets = [];
  const headers = { "User-Agent": "VaniAssistant/2.0 (https://github.com/simrankumarmalla/Vani-ai)" };
  try {
    const ddg = await fetch(
      `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`,
      { headers, signal: AbortSignal.timeout(5000) }
    );
    if (ddg.ok) {
      const data = await ddg.json();
      if (data.Answer) snippets.push(`Direct Answer: ${data.Answer}`);
      if (data.AbstractText) snippets.push(`Summary: ${data.AbstractText}`);
    }
  } catch {}

  try {
    const wiki = await fetch(
      `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(query)}&format=json&srlimit=2`,
      { headers, signal: AbortSignal.timeout(5000) }
    );
    if (wiki.ok) {
      const data = await wiki.json();
      const hits = data?.query?.search || [];
      if (hits[0]?.title) {
        const sumRes = await fetch(
          `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hits[0].title)}`,
          { headers, signal: AbortSignal.timeout(5000) }
        );
        if (sumRes.ok) {
          const sumData = await sumRes.json();
          if (sumData.extract) snippets.push(`Wikipedia (${hits[0].title}): ${sumData.extract}`);
        }
      }
    }
  } catch {}
  return snippets.join("\n");
}

async function lookupFact(query) {
  const clean = String(query || "").trim();
  if (!clean) return "Please provide a specific topic or question to verify.";

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (apiKey && apiKey !== "your_gemini_api_key_here") {
    const nowStr = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" });
    const searchPrompt = `Today's date is ${nowStr}. Using live web search results, provide a concise, verified factual answer (plain text, no markdown) for: ${clean}`;
    for (const modelName of ["gemini-2.5-flash-lite", "gemini-2.5-flash"]) {
      try {
        const r = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: searchPrompt }] }],
              tools: [{ google_search: {} }],
              generationConfig: { temperature: 0.1 },
            }),
            signal: AbortSignal.timeout(9000),
          }
        );
        if (r.ok) {
          const data = await r.json();
          const txt = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("").trim();
          if (txt) return `Verified Fact (${nowStr}): ${redactSecrets(txt)}`;
        }
      } catch {}
    }
  }

  const backup = await wikiAndDdgFallback(clean);
  if (backup) return `Verified Reference:\n${backup}`;
  return `No live verification summary found for "${clean}".`;
}

async function recallTimeline(memoryStore, userId, query = "", channelKey = "mode_1") {
  const clean = String(query || "").trim().toLowerCase();
  const [memories, goals, chats] = await Promise.all([
    memoryStore.listMemories(userId).catch(() => []),
    memoryStore.listGoals(userId).catch(() => []),
    memoryStore.getRecentChatHistory(userId, channelKey, 25).catch(() => []),
  ]);

  const tokens = clean.split(/\s+/).filter((t) => t.length >= 2);
  const matchFn = (txt) => {
    if (!tokens.length) return true;
    const low = String(txt || "").toLowerCase();
    return tokens.some((tk) => low.includes(tk));
  };

  const lines = [];
  for (const m of memories.filter((m) => matchFn(m.content)).slice(0, 8)) {
    lines.push(`[Memory • ${m.category}] ${m.content}`);
  }
  for (const g of goals.filter((g) => matchFn(`${g.title} ${g.current_plan}`)).slice(0, 5)) {
    lines.push(`[Goal • ${g.progress_percent}%] ${g.title} — ${g.current_plan || "In progress"}`);
  }
  for (const c of chats.filter((c) => matchFn(c.content)).slice(-8)) {
    lines.push(`[Chat • ${c.role}] ${String(c.content).slice(0, 180)}`);
  }

  return lines.length
    ? lines.join("\n")
    : "No matching past records found in your timeline for that query.";
}

async function rememberThis(memoryStore, userId, { category = "fact", content = "", importance = 4 } = {}) {
  const cleanContent = String(content || "").trim();
  if (!cleanContent) return "Nothing specified to remember.";
  const created = await memoryStore.createMemory(userId, {
    category,
    content: cleanContent,
    importance,
  });
  return `Saved to long-term memory (${created.category}): "${created.content}"`;
}

function startStudyTimer(minutes, topic = "Focus Session") {
  const mins = Math.max(1, Math.min(180, parseInt(minutes, 10) || 25));
  const cleanTopic = String(topic || "Focus Session").trim().slice(0, 80) || "Focus Session";
  const endsAt = new Date(Date.now() + mins * 60 * 1000).toISOString();
  return {
    ok: true,
    timer: { minutes: mins, topic: cleanTopic, endsAt },
    message: `Started a ${mins}-minute focus timer for "${cleanTopic}". I'll notify you right here when time is up!`,
  };
}

module.exports = {
  WEB_QUICK_APPS,
  stripAppFillers,
  validateSafeWebUrl,
  resolveQuickApp,
  parseSearchCommand,
  parseQuickAppCommand,
  formatPositiveActionReply,
  getCurrentDatetime,
  wikiAndDdgFallback,
  lookupFact,
  recallTimeline,
  rememberThis,
  startStudyTimer,
};
