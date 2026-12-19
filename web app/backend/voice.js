require("./env");

const FALLBACK_VOICE_ENGINE = "Browser Speech Synthesis Fallback";
const ELEVENLABS_VOICE_ENGINE = "ElevenLabs Streaming Voice";
const DEFAULT_ELEVENLABS_VOICE_ID = "EXAVITQu4vr4xnSDxMaL";
const DEFAULT_ELEVENLABS_MODEL_ID = "eleven_multilingual_v2";
const ELEVENLABS_OUTPUT_FORMAT = "mp3_44100_128";

const PROSODY_PROFILES = {
  warm: { stability: 0.44, similarity_boost: 0.80, style: 0.56, speed: 0.98 },
  soft: { stability: 0.54, similarity_boost: 0.82, style: 0.34, speed: 0.93 },
  excited: { stability: 0.34, similarity_boost: 0.78, style: 0.72, speed: 1.07 },
  thoughtful: { stability: 0.56, similarity_boost: 0.80, style: 0.28, speed: 0.92 },
  playful: { stability: 0.38, similarity_boost: 0.78, style: 0.65, speed: 1.04 },
  study: { stability: 0.62, similarity_boost: 0.82, style: 0.20, speed: 1.00 },
  neutral: { stability: 0.45, similarity_boost: 0.78, style: 0.40, speed: 1.00 },
};

const PROSODY_TAG_RX = /\[\s*(warm|excited|soft|thoughtful|playful|calm|sad|study|focused|neutral)\s*\]/gi;

let _lastTtsFailed = false;
let _lastErrorSummary = "";
let _isMuted = false;

function getElevenLabsApiKey() {
  return String(process.env.ELEVENLABS_API_KEY || "").trim();
}

function getElevenLabsVoiceId() {
  return String(process.env.ELEVENLABS_VOICE_ID || "").trim() || DEFAULT_ELEVENLABS_VOICE_ID;
}

function getElevenLabsModelId() {
  return String(process.env.ELEVENLABS_MODEL_ID || "").trim() || DEFAULT_ELEVENLABS_MODEL_ID;
}

function getElevenLabsStreamUrl(voiceId) {
  const baseUrl =
    String(process.env.VANI_ELEVENLABS_BASE_URL || "").trim().replace(/\/+$/, "") ||
    "https://api.elevenlabs.io";
  return `${baseUrl}/v1/text-to-speech/${encodeURIComponent(voiceId)}/stream?output_format=${ELEVENLABS_OUTPUT_FORMAT}`;
}

function hasValidElevenLabsConfig() {
  const provider = String(process.env.VANI_TTS_PROVIDER || "elevenlabs").trim().toLowerCase();
  return provider === "elevenlabs" && Boolean(getElevenLabsApiKey()) && Boolean(getElevenLabsVoiceId());
}

function getLastErrorSummary() {
  if (!hasValidElevenLabsConfig()) {
    if (!getElevenLabsApiKey()) return "ELEVENLABS_API_KEY not set";
    return "VANI_TTS_PROVIDER is not set to elevenlabs";
  }
  return _lastErrorSummary || "";
}

function getActiveVoiceEngine() {
  return !_lastTtsFailed && hasValidElevenLabsConfig()
    ? ELEVENLABS_VOICE_ENGINE
    : FALLBACK_VOICE_ENGINE;
}

function setMuted(muted) {
  _isMuted = Boolean(muted);
}

function isMuted() {
  return _isMuted;
}

function normalizeProsodyTone(rawTone = "", mood = "partner") {
  const t = String(rawTone || "").trim().toLowerCase();
  if (t === "calm" || t === "sad") return "soft";
  if (t === "focused") return "study";
  if (PROSODY_PROFILES[t]) return t;
  return String(mood || "").toLowerCase() === "study" ? "study" : "warm";
}

function inferProsodyTone(cleanText = "", mood = "partner") {
  if (String(mood || "").toLowerCase() === "study") return "study";
  const txt = String(cleanText || "").trim();
  if (!txt) return "warm";
  if (/\b(?:hmm+|uh+|wait|let me think|actually)\b|\.\.\./i.test(txt)) return "thoughtful";
  if (/!\s*$/.test(txt) && /\b(?:yay|awesome|amazing|love|so happy|excited|proud|congrats|haha|hehe)\b/i.test(txt)) {
    return "excited";
  }
  if (/\b(?:haha|hehe|tease|naughty|silly)\b/i.test(txt)) return "playful";
  if (/\b(?:sorry|miss you|tired|rest|gentle|hug|breathe|okay jaan)\b/i.test(txt)) return "soft";
  return "warm";
}

function resolveProsodyVoiceSettings(tone = "warm", mood = "partner") {
  const resolvedTone = normalizeProsodyTone(tone, mood);
  const p = PROSODY_PROFILES[resolvedTone] || PROSODY_PROFILES.neutral;
  return {
    tone: resolvedTone,
    stability: p.stability,
    similarity_boost: p.similarity_boost,
    style: p.style,
    speed: p.speed,
  };
}

function parseProsodyText(rawText, mood = "partner", explicitTone = "") {
  const input = String(rawText || "");
  let matchedTag = "";
  const matches = input.match(PROSODY_TAG_RX);
  if (matches && matches.length > 0) {
    matchedTag = matches[0].replace(/[\[\]\s]/g, "");
  }
  const cleanText = input
    .replace(PROSODY_TAG_RX, " ")
    .replace(/[—–]/g, "... ")
    .replace(/[ \t]+/g, " ")
    .trim();
  const chosenTone = explicitTone || matchedTag || inferProsodyTone(cleanText, mood);
  const voiceSettings = resolveProsodyVoiceSettings(chosenTone, mood);
  return {
    tone: voiceSettings.tone,
    cleanText,
    voiceSettings: {
      stability: voiceSettings.stability,
      similarity_boost: voiceSettings.similarity_boost,
      style: voiceSettings.style,
      speed: voiceSettings.speed,
    },
  };
}

function cleanTextForSpeech(text) {
  if (!text) return "";
  return String(text)
    .replace(PROSODY_TAG_RX, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\([^\)]+\)/g, "$1")
    .replace(/https?:\/\/\S+|www\.\S+/g, "link")
    .replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}\u{2600}-\u{27BF}\u{1F900}-\u{1F9FF}\u{1FA70}-\u{1FAFF}\uFE0F\u200D]+/gu, " ")
    .replace(/[—–]/g, "... ")
    .replace(/[#*_~>]/g, "")
    .replace(/^\s*[-+•]\s+/gm, "")
    .replace(/([a-zA-Z0-9])\r?\n+/g, "$1. ")
    .replace(/\r?\n+/g, " ")
    .replace(/([.!?]){2,}/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

function splitTextForTts(text, maxLen = 280) {
  const clean = String(text || "").trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];
  const sentences = clean.split(/(?<=[.!?।])\s+/);
  const chunks = [];
  let cur = "";
  for (const s of sentences) {
    if (!s) continue;
    if (s.length > maxLen) {
      if (cur) {
        chunks.push(cur);
        cur = "";
      }
      for (let i = 0; i < s.length; i += maxLen) chunks.push(s.slice(i, i + maxLen));
      continue;
    }
    const candidate = cur ? `${cur} ${s}` : s;
    if (candidate.length <= maxLen) cur = candidate;
    else {
      if (cur) chunks.push(cur);
      cur = s;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

function splitSentencesWithProsody(text, mood = "partner", explicitTone = "") {
  const raw = String(text || "").trim();
  if (!raw) return [];
  const rawChunks = cleanTextForSpeech(
    raw.replace(PROSODY_TAG_RX, (_, tag) => `@@PROSODYTAG${String(tag).toLowerCase()}@@ `)
  );
  const rawParts = rawChunks
    .split(/(?<=[.!?।])\s+|\r?\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  let carryTone = explicitTone || "";
  const items = [];
  for (const part of rawParts) {
    let localTag = "";
    const restored = part.replace(/@@PROSODYTAG([a-z]+)@@\s*/gi, (_, tag) => {
      if (!localTag) localTag = tag;
      return `[${tag}] `;
    });
    const parsed = parseProsodyText(restored, mood, localTag || carryTone);
    if (localTag) carryTone = localTag;
    if (!parsed.cleanText) continue;
    for (const chunk of splitTextForTts(parsed.cleanText, 280)) {
      items.push({ text: chunk, tone: parsed.tone, voiceSettings: parsed.voiceSettings });
    }
  }
  return items;
}

async function requestElevenLabsAudioBuffer(
  textChunk,
  apiKey,
  voiceId,
  modelId = DEFAULT_ELEVENLABS_MODEL_ID,
  options = {}
) {
  const endpoint = getElevenLabsStreamUrl(voiceId);
  const prosody = parseProsodyText(textChunk, options.mood || "partner", options.tone || "");
  if (!prosody.cleanText) throw new Error("Empty speech chunk");
  const timeoutMs = Math.max(100, parseInt(process.env.VANI_ELEVENLABS_TIMEOUT_MS || "15000", 10) || 15000);

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text: prosody.cleanText,
          model_id: modelId,
          voice_settings: prosody.voiceSettings,
        }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!res.ok) {
        const err = new Error(`HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }
      const buffer = Buffer.from(await res.arrayBuffer());
      if (!buffer.length) throw new Error("Empty audio response");
      return { buffer, mime: "audio/mpeg", tone: prosody.tone };
    } catch (err) {
      if (attempt === 0 && (err.status === 429 || err.status >= 500 || err.name === "TimeoutError")) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      throw err;
    }
  }
}

async function synthesizeSpeech(text, options = {}) {
  const sentences = splitSentencesWithProsody(text, options.mood || "partner", options.tone || "");
  if (!sentences.length) return { buffer: null, mime: null, engine: getActiveVoiceEngine() };
  if (!hasValidElevenLabsConfig()) {
    _lastTtsFailed = true;
    _lastErrorSummary = !getElevenLabsApiKey() ? "ELEVENLABS_API_KEY not set" : "Provider disabled";
    return { buffer: null, mime: null, engine: FALLBACK_VOICE_ENGINE };
  }

  const apiKey = getElevenLabsApiKey();
  const voiceId = getElevenLabsVoiceId();
  const modelId = getElevenLabsModelId();

  try {
    const parts = new Array(sentences.length);
    for (let i = 0; i < sentences.length; i += 3) {
      const batch = sentences.slice(i, i + 3).map((item, offset) =>
        requestElevenLabsAudioBuffer(item.text, apiKey, voiceId, modelId, {
          mood: options.mood || "partner",
          tone: options.tone || item.tone,
        }).catch((err) => {
          if (voiceId !== DEFAULT_ELEVENLABS_VOICE_ID && [400, 402, 404].includes(err?.status)) {
            return requestElevenLabsAudioBuffer(item.text, apiKey, DEFAULT_ELEVENLABS_VOICE_ID, modelId, {
              mood: options.mood || "partner",
              tone: options.tone || item.tone,
            });
          }
          throw err;
        }).then((r) => {
          parts[i + offset] = r.buffer;
        })
      );
      await Promise.all(batch);
    }
    _lastTtsFailed = false;
    _lastErrorSummary = "";
    return {
      buffer: Buffer.concat(parts),
      mime: "audio/mpeg",
      engine: ELEVENLABS_VOICE_ENGINE,
      tone: sentences[0].tone,
    };
  } catch (err) {
    _lastTtsFailed = true;
    _lastErrorSummary = err?.status ? `HTTP ${err.status}` : (err?.name || "Request failed");
    console.warn(`[Vani Voice Fallback] ElevenLabs failed (${_lastErrorSummary}): ${err?.message || "error"}`);
    return { buffer: null, mime: null, engine: FALLBACK_VOICE_ENGINE };
  }
}

module.exports = {
  ELEVENLABS_VOICE_ENGINE,
  FALLBACK_VOICE_ENGINE,
  PROSODY_PROFILES,
  setMuted,
  isMuted,
  hasValidElevenLabsConfig,
  getLastErrorSummary,
  getActiveVoiceEngine,
  cleanTextForSpeech,
  parseProsodyText,
  resolveProsodyVoiceSettings,
  splitSentencesWithProsody,
  synthesizeSpeech,
};
