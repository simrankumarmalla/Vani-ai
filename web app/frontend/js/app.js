(() => {
  const $ = (id) => document.getElementById(id);

  const API_BASE = String(window.VANI_API_BASE_URL || "").trim().replace(/\/+$/, "");
  function apiUrl(route) {
    if (!route.startsWith("/")) return `${API_BASE}/${route}`;
    return `${API_BASE}${route}`;
  }

  let sessionBearerToken = "";
  let currentUser = null;
  let currentMood = "study";
  let isMuted = false;
  let isMoodMorphing = false;
  let isSessionReady = false;

  const SVG_ICONS = {
    heart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>`,
    book: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>`,
    volumeOn: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`,
    volumeOff: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>`,
    sendArrow: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 7-7 7 7"/><path d="M12 19V5"/></svg>`,
    stop: `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>`,
    pause: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`,
    play: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 4 20 12 6 20 6 4"/></svg>`,
  };

  async function authFetch(url, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    if (sessionBearerToken) {
      headers.Authorization = `Bearer ${sessionBearerToken}`;
    }
    const res = await fetch(apiUrl(url), Object.assign({}, options, {
      headers,
      credentials: "include",
    }));
    if (res.status === 401 && url !== "/api/auth/me" && url !== "/api/auth/google") {
      showGoogleLogin("Session expired. Please sign in with Google again.");
    }
    return res;
  }

  // DOM References
  const brandStatus = $("brandStatus");
  const avatarStateLabel = $("avatarStateLabel");
  const pillPing = $("pillPing");
  const pillVoice = $("pillVoice");
  const pillCloud = $("pillCloud");
  const pillBattery = $("pillBattery");
  const btnMood = $("btnMood");
  const btnTopMenu = $("btnTopMenu");
  const topMenuPopover = $("topMenuPopover");
  const btnSettings = $("btnSettings");
  const btnOpenGoalsMenu = $("btnOpenGoalsMenu");
  const btnQuickApps = $("btnQuickApps");
  const btnHeaderLogout = $("btnHeaderLogout");
  const menuUserProfile = $("menuUserProfile");
  const menuUserAvatar = $("menuUserAvatar");
  const menuUserName = $("menuUserName");
  const menuUserEmail = $("menuUserEmail");

  const chatScroll = $("chatScroll");
  const entryMsg = $("entryMsg");
  const btnSend = $("btnSend");
  const btnUpload = $("btnUpload");
  const btnVoiceToggle = $("btnVoiceToggle");
  const btnHandsFree = $("btnHandsFree");
  const filePicker = $("filePicker");
  const attachChip = $("attachChip");
  const attachThumb = $("attachThumb");
  const attachChipName = $("attachChipName");
  const btnRemoveAttach = $("btnRemoveAttach");
  const thinkingBar = $("thinkingBar");
  const captionWords = $("captionWords");
  const dualAudioViz = $("dualAudioViz");
  const vizStateLabel = $("vizStateLabel");
  const dualVizBars = $("dualVizBars");
  const btnStopSpeaking = $("btnStopSpeaking");
  const threeHeartBgEl = $("threeHeartBg");

  const proactiveBanner = $("proactiveBanner");
  const proactiveBannerType = $("proactiveBannerType");
  const proactiveBannerTitle = $("proactiveBannerTitle");
  const proactiveBannerMsg = $("proactiveBannerMsg");
  const btnProactiveAccept = $("btnProactiveAccept");
  const btnProactiveDismiss = $("btnProactiveDismiss");

  const settingsModal = $("settingsModal");
  const quickAppsModal = $("quickAppsModal");
  const tabBtnMemories = $("tabBtnMemories");
  const tabBtnGoals = $("tabBtnGoals");
  const tabBtnProactive = $("tabBtnProactive");
  const tabBodyMemories = $("tabBodyMemories");
  const tabBodyGoals = $("tabBodyGoals");
  const tabBodyProactive = $("tabBodyProactive");
  const modalTabCaption = $("modalTabCaption");

  const memCategoryFilter = $("memCategoryFilter");
  const memSearchInput = $("memSearchInput");
  const memAddCategory = $("memAddCategory");
  const entryNewMem = $("entryNewMem");
  const btnSaveMem = $("btnSaveMem");
  const savedNotesList = $("savedNotesList");

  const goalTitleInput = $("goalTitleInput");
  const goalDomainSelect = $("goalDomainSelect");
  const goalDateInput = $("goalDateInput");
  const btnCreateGoal = $("btnCreateGoal");
  const goalsList = $("goalsList");

  const btnRefreshProactive = $("btnRefreshProactive");
  const proactiveList = $("proactiveList");

  const googleLoginOverlay = $("googleLoginOverlay");
  const loginErrorMsg = $("loginErrorMsg");
  const googleSignInBtnWrap = $("googleSignInBtnWrap");
  const loginConfigNote = $("loginConfigNote");

  const micPopup = $("micPopup");
  const micPopupStatus = $("micPopupStatus");
  const micPopupSub = $("micPopupSub");
  const micWaveBars = $("micWaveBars");
  const btnMicPause = $("btnMicPause");
  const btnMicSendNow = $("btnMicSendNow");
  const btnMicCancel = $("btnMicCancel");

  let attachedFile = null;
  let thinkingCount = 0;
  let isSpeakingState = false;
  let isVoicePlaybackActive = false;
  let responseEpoch = 0;
  let activeTurnAbort = null;
  const activeSpeakAborts = new Set();

  let audioCtx = null;
  let currentAudio = null;
  let analyser = null;
  let dataArray = null;
  let freqArray = null;
  let audioUsesAnalyser = false;
  let speechEpoch = 0;
  let isSpeechPaused = false;
  let activeAudioBlobUrl = null;
  let activeSpeechResolve = null;
  let activeCaptionWords = [];
  let activeSpokenText = "";
  let activeSpeechWordPtr = 0;
  let activeSpeechPlaybackPlan = null;
  let activeProactiveSuggestion = null;
  let cachedMemories = [];
  let editingMemoryId = null;

  function setVaniStatus(label) {
    brandStatus.textContent = "VANI";
    avatarStateLabel.textContent = label;
  }

  let autoScrollRaf = null;
  function scrollChatToBottom(smooth = true) {
    if (!chatScroll) return;
    chatScroll.scrollTop = chatScroll.scrollHeight;
    if (autoScrollRaf) cancelAnimationFrame(autoScrollRaf);
    autoScrollRaf = requestAnimationFrame(() => {
      autoScrollRaf = requestAnimationFrame(() => {
        autoScrollRaf = null;
        if (!chatScroll) return;
        if (smooth && typeof chatScroll.scrollTo === "function") {
          try { chatScroll.scrollTo({ top: chatScroll.scrollHeight, behavior: "smooth" }); } catch {}
        }
        chatScroll.scrollTop = chatScroll.scrollHeight;
      });
    });
  }

  function isResponseBusy() {
    return thinkingCount > 0 || isSpeakingState || (isVoicePlaybackActive && !isSpeechPaused);
  }

  function syncComposerState() {
    const busy = isResponseBusy();
    if (entryMsg) entryMsg.disabled = false;
    if (btnSend) {
      btnSend.dataset.mode = busy ? "stop" : "send";
      btnSend.setAttribute("aria-label", busy ? "Stop response" : "Send Message");
      btnSend.classList.toggle("is-stop-mode", busy);
      btnSend.innerHTML = busy ? SVG_ICONS.stop : SVG_ICONS.sendArrow;
    }
  }

  function setSpeakingActiveState(active) {
    isSpeakingState = Boolean(active);
    window.vaniAvatar?.setSpeaking(isSpeakingState);
    if (threeHeartBgEl) {
      threeHeartBgEl.classList.toggle("is-speaking", isSpeakingState);
      if (!isSpeakingState) threeHeartBgEl.style.removeProperty("--heart-audio-pulse");
    }
    syncComposerState();
  }

  function pushThinking(delta) {
    thinkingCount = Math.max(0, thinkingCount + delta);
    const show = thinkingCount > 0;
    thinkingBar.classList.toggle("hidden", !show);
    thinkingBar.dataset.indicator = currentMood === "partner" ? "heart" : "book";
    window.vaniAvatar?.setThinking(show);
    syncComposerState();
    scrollChatToBottom(false);
    setVaniStatus(show ? "Thinking..." : (handsFreeActive ? "Listening" : "Online"));
  }

  const modeChats = { study: [], partner: [] };
  function addChatBubble(sender, message, isVani = true, mood = currentMood) {
    const cleanMsg = String(message || "").trim();
    if (!cleanMsg) return;
    modeChats[mood].push({ sender: isVani ? "VANI" : sender, message: cleanMsg, isVani });
    if (mood !== currentMood) return;
    const row = document.createElement("div");
    row.className = `chat-row ${isVani ? "vani" : "simran"}`;
    const bubble = document.createElement("div");
    bubble.className = "chat-bubble";
    const hdr = document.createElement("div");
    hdr.className = "bubble-header";
    hdr.textContent = isVani ? "VANI" : (sender || currentUser?.name || "You");
    const body = document.createElement("div");
    body.className = "bubble-body";
    body.textContent = cleanMsg;
    const meta = document.createElement("div");
    meta.className = "bubble-meta";
    const t = document.createElement("span");
    t.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    meta.appendChild(t);
    bubble.appendChild(hdr);
    bubble.appendChild(body);
    bubble.appendChild(meta);
    row.appendChild(bubble);
    chatScroll.appendChild(row);
    scrollChatToBottom(true);
  }

  function renderChatForMode(mood) {
    chatScroll.innerHTML = "";
    const list = modeChats[mood] || [];
    if (!list.length) {
      const greeting = mood === "study"
        ? "Study Buddy ready! Share your goals, habits, or coding questions."
        : "Welcome back! Tell me what is on your mind today.";
      addChatBubble("VANI", greeting, true, mood);
      return;
    }
    for (const item of list) {
      const row = document.createElement("div");
      row.className = `chat-row ${item.isVani ? "vani" : "simran"}`;
      const bubble = document.createElement("div");
      bubble.className = "chat-bubble";
      const hdr = document.createElement("div");
      hdr.className = "bubble-header";
      hdr.textContent = item.sender;
      const body = document.createElement("div");
      body.className = "bubble-body";
      body.textContent = item.message;
      bubble.appendChild(hdr);
      bubble.appendChild(body);
      row.appendChild(bubble);
      chatScroll.appendChild(row);
    }
    scrollChatToBottom(false);
  }

  // Audio playback + 60 FPS Lip-Sync
  function ensureAudioUnlocked() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      return audioCtx.resume().catch(() => {});
    }
    return Promise.resolve();
  }

  function renderCaptions(words, activeIdx) {
    captionWords.innerHTML = "";
    if (!words || !words.length) {
      const s = document.createElement("span");
      s.className = "word-upcoming";
      s.textContent = "Waiting for your voice, my sweet Simran...";
      captionWords.appendChild(s);
      return;
    }
    words.forEach((w, i) => {
      const span = document.createElement("span");
      span.textContent = w + (i < words.length - 1 ? " " : "");
      span.className = i < activeIdx ? "word-spoken" : i === activeIdx ? "word-current" : "word-upcoming";
      captionWords.appendChild(span);
    });
  }

  function stopSpeaking() {
    speechEpoch += 1;
    isVoicePlaybackActive = false;
    isSpeechPaused = false;
    audioUsesAnalyser = false;
    if (currentAudio) {
      try { currentAudio.pause(); currentAudio.currentTime = 0; } catch {}
      currentAudio = null;
    }
    if (activeAudioBlobUrl) {
      try { URL.revokeObjectURL(activeAudioBlobUrl); } catch {}
      activeAudioBlobUrl = null;
    }
    try { window.speechSynthesis?.cancel(); } catch {}
    window.VaniLipSync?.stop();
    window.vaniAudioLevel = 0;
    setSpeakingActiveState(false);
    btnStopSpeaking.innerHTML = SVG_ICONS.pause;
    if (activeSpeechResolve) {
      const done = activeSpeechResolve;
      activeSpeechResolve = null;
      try { done(); } catch {}
    }
  }

  function pumpAnalyser() {
    if (!currentAudio || currentAudio.paused || currentAudio.ended) {
      window.VaniLipSync?.stop();
      window.vaniAudioLevel = 0;
      setSpeakingActiveState(false);
      return;
    }
    if (window.VaniLipSync) {
      const lip = audioUsesAnalyser
        ? window.VaniLipSync.tick({ audio: currentAudio, analyser, timeData: dataArray, freqData: freqArray })
        : window.VaniLipSync.tick({ audio: currentAudio, simSpeechLevel: 0.45 });
      window.vaniAudioLevel = lip.audioLevel;
    }
    if (threeHeartBgEl && isSpeakingState) {
      threeHeartBgEl.style.setProperty("--heart-audio-pulse", ((window.vaniAudioLevel || 0) * 0.055).toFixed(4));
    }
    if (currentAudio.duration > 0 && activeCaptionWords.length > 0) {
      const prog = Math.min(1, currentAudio.currentTime / currentAudio.duration);
      const idx = Math.min(activeCaptionWords.length - 1, Math.floor(prog * activeCaptionWords.length));
      activeSpeechWordPtr = idx;
      renderCaptions(activeCaptionWords, idx);
    }
    requestAnimationFrame(pumpAnalyser);
  }

  function base64ToBlobUrl(b64, mime = "audio/mpeg") {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: mime }));
  }

  async function playAudioUrl(url, spokenText, expectedEpoch) {
    await ensureAudioUnlocked();
    if (expectedEpoch !== speechEpoch) return;
    return new Promise((resolve) => {
      activeSpeechResolve = resolve;
      activeSpokenText = spokenText;
      const audio = new Audio(url);
      currentAudio = audio;
      audioUsesAnalyser = false;
      try {
        if (audioCtx && audioCtx.state === "running") {
          const src = audioCtx.createMediaElementSource(audio);
          analyser = audioCtx.createAnalyser();
          analyser.fftSize = 512;
          dataArray = new Uint8Array(analyser.fftSize);
          freqArray = new Uint8Array(analyser.frequencyBinCount);
          src.connect(analyser);
          analyser.connect(audioCtx.destination);
          audioUsesAnalyser = true;
        }
      } catch {}
      audio.onplay = () => {
        if (currentAudio !== audio || expectedEpoch !== speechEpoch) return;
        setVaniStatus("Speaking");
        window.VaniLipSync?.startUtterance(activeSpokenText);
        setSpeakingActiveState(true);
        requestAnimationFrame(pumpAnalyser);
      };
      const done = () => {
        if (currentAudio === audio) stopSpeaking();
        resolve();
      };
      audio.onended = done;
      audio.onerror = done;
      audio.play().catch(done);
    });
  }

  async function fetchSpeakBlobUrl(text, expectedEpoch, tone = "") {
    if (!text || expectedEpoch !== speechEpoch) return null;
    const ctrl = new AbortController();
    activeSpeakAborts.add(ctrl);
    try {
      const res = await authFetch("/api/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, tone, mood: currentMood }),
        signal: ctrl.signal,
      });
      if (res.ok && res.headers.get("Content-Type")?.includes("audio")) {
        const blob = await res.blob();
        return URL.createObjectURL(blob);
      }
    } catch {} finally {
      activeSpeakAborts.delete(ctrl);
    }
    return null;
  }

  async function playVoiceReply(text, audioB64, mime, fallback, extra = [], tones = []) {
    if (isMuted || !text) return;
    stopSpeaking();
    const myEpoch = speechEpoch;
    isVoicePlaybackActive = true;
    activeSpokenText = text;
    activeCaptionWords = text.split(/\s+/).filter(Boolean);
    renderCaptions(activeCaptionWords, 0);

    try {
      if (audioB64) {
        activeAudioBlobUrl = base64ToBlobUrl(audioB64, mime || "audio/mpeg");
        const restTasks = extra.map((s, i) => fetchSpeakBlobUrl(s, myEpoch, tones[i] || ""));
        await playAudioUrl(activeAudioBlobUrl, text, myEpoch);
        for (let i = 0; i < restTasks.length; i++) {
          if (myEpoch !== speechEpoch) return;
          const u = await restTasks[i];
          if (!u || myEpoch !== speechEpoch) break;
          activeAudioBlobUrl = u;
          await playAudioUrl(u, extra[i], myEpoch);
        }
        return;
      }
      if ("speechSynthesis" in window) {
        await new Promise((res) => {
          const u = new SpeechSynthesisUtterance(text);
          u.onstart = () => setSpeakingActiveState(true);
          u.onend = () => { stopSpeaking(); res(); };
          u.onerror = () => { stopSpeaking(); res(); };
          window.speechSynthesis.speak(u);
        });
      }
    } finally {
      isVoicePlaybackActive = false;
      setSpeakingActiveState(false);
    }
  }

  function stopAllResponseActivity() {
    responseEpoch += 1;
    if (activeTurnAbort) {
      try { activeTurnAbort.abort(); } catch {}
      activeTurnAbort = null;
    }
    for (const c of Array.from(activeSpeakAborts)) {
      try { c.abort(); } catch {}
    }
    activeSpeakAborts.clear();
    thinkingCount = 0;
    thinkingBar.classList.add("hidden");
    stopSpeaking();
    syncComposerState();
  }

  // Send message handler
  async function sendMessage() {
    if (isResponseBusy()) return;
    const text = entryMsg.value.trim();
    const att = attachedFile ? { ...attachedFile } : null;
    if (!text && !att) return;
    ensureAudioUnlocked();

    const turnMood = currentMood;
    const myEpoch = responseEpoch;
    entryMsg.value = "";
    attachedFile = null;
    attachChip.classList.add("hidden");
    addChatBubble(currentUser?.name || "You", text || `[Attached ${att.name}]`, false, turnMood);

    pushThinking(1);
    activeTurnAbort = new AbortController();
    try {
      const res = await authFetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, mood: turnMood, attachment: att, speak: !isMuted }),
        signal: activeTurnAbort.signal,
      });
      const data = await res.json();
      pushThinking(-1);
      if (myEpoch !== responseEpoch) return;
      const reply = data.reply || "I am right here with you!";
      addChatBubble("VANI", reply, true, turnMood);
      if (!isMuted && data.audioBase64) {
        await playVoiceReply(
          reply,
          data.audioBase64,
          data.audioMime,
          data.audioFallback,
          data.remainingSentences || [],
          data.remainingSentenceTones || []
        );
      }
      refreshProactiveSuggestions();
    } catch (err) {
      pushThinking(-1);
      if (err?.name !== "AbortError") {
        addChatBubble("VANI", `Could not reach backend: ${err.message}`, true, turnMood);
      }
    }
  }

  btnSend.addEventListener("click", () => {
    if (isResponseBusy()) {
      stopAllResponseActivity();
    } else {
      sendMessage();
    }
  });
  entryMsg.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (!isResponseBusy()) sendMessage();
    }
  });

  // Attachment & Clipboard Paste
  function attachFileObject(file) {
    if (!file || file.size > 5 * 1024 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || "");
      const b64 = res.includes(",") ? res.split(",")[1] : "";
      if (!b64) return;
      attachedFile = { name: file.name || "pasted-image.png", mime: file.type, dataBase64: b64 };
      attachChipName.textContent = attachedFile.name;
      if (file.type.startsWith("image/")) {
        attachThumb.src = res;
        attachThumb.classList.remove("hidden");
      } else {
        attachThumb.classList.add("hidden");
      }
      attachChip.classList.remove("hidden");
    };
    reader.readAsDataURL(file);
  }
  btnUpload.addEventListener("click", () => filePicker.click());
  filePicker.addEventListener("change", () => {
    if (filePicker.files?.[0]) attachFileObject(filePicker.files[0]);
    filePicker.value = "";
  });
  btnRemoveAttach.addEventListener("click", () => {
    attachedFile = null;
    attachChip.classList.add("hidden");
  });
  entryMsg.addEventListener("paste", (e) => {
    const items = e.clipboardData?.items || [];
    for (const item of items) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        e.preventDefault();
        attachFileObject(item.getAsFile());
        return;
      }
    }
  });

  // Dual visualizer + Voice Toggle + Pause/Resume
  btnVoiceToggle.addEventListener("click", async () => {
    isMuted = !isMuted;
    btnVoiceToggle.innerHTML = isMuted ? SVG_ICONS.volumeOff : SVG_ICONS.volumeOn;
    pillVoice.textContent = isMuted ? "Voice Muted" : "Voice On";
    if (isMuted) stopSpeaking();
    authFetch("/api/voice-toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ muted: isMuted }),
    }).catch(() => {});
  });

  btnStopSpeaking.addEventListener("click", () => {
    if (!currentAudio) return;
    if (!isSpeechPaused) {
      isSpeechPaused = true;
      currentAudio.pause();
      btnStopSpeaking.innerHTML = SVG_ICONS.play;
      setSpeakingActiveState(false);
    } else {
      isSpeechPaused = false;
      currentAudio.play().catch(() => {});
      btnStopSpeaking.innerHTML = SVG_ICONS.pause;
      setSpeakingActiveState(true);
    }
  });

  // Hands-free mic (VAD + mid-thought awareness)
  let handsFreeActive = false;
  let micPausedByUser = false;
  let micStream = null;
  let micAnalyser = null;
  let micTimeData = null;
  let micFreqData = null;
  let mediaRecorder = null;
  let recordedChunks = [];

  function analyzeTranscriptTurnCompletion(rawInterim = "", { speechDurationMs = 0 } = {}) {
    const clean = String(rawInterim || "").trim();
    const rx = /(?:\b(?:um+|uh+|hmm+|like|so|and|but|or|because|matlab|toh)\s*(?:\.\.\.|,)?|[,\-—]|\.\.\.)$/i;
    if (clean && rx.test(clean)) return { isMidThought: true, silenceHoldMs: 1450 };
    if (clean && (/[.?!]$/.test(clean) || clean.split(/\s+/).length >= 3)) return { isMidThought: false, silenceHoldMs: 420 };
    if (speechDurationMs > 0 && speechDurationMs < 650) return { isMidThought: true, silenceHoldMs: 1250 };
    return { isMidThought: false, silenceHoldMs: 440 };
  }

  function stopHandsFreeEngine() {
    handsFreeActive = false;
    micPausedByUser = false;
    if (mediaRecorder && mediaRecorder.state === "recording") {
      try { mediaRecorder.stop(); } catch {}
    }
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
    }
    micPopup.classList.add("hidden");
    btnHandsFree.classList.remove("mic-active-ring");
  }

  btnHandsFree.addEventListener("click", async () => {
    if (handsFreeActive) return stopHandsFreeEngine();
    if (!navigator.mediaDevices?.getUserMedia) return;
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      await ensureAudioUnlocked();
      const src = audioCtx.createMediaStreamSource(micStream);
      micAnalyser = audioCtx.createAnalyser();
      micAnalyser.fftSize = 512;
      micTimeData = new Uint8Array(micAnalyser.fftSize);
      micFreqData = new Uint8Array(micAnalyser.frequencyBinCount);
      src.connect(micAnalyser);
      handsFreeActive = true;
      btnHandsFree.classList.add("mic-active-ring");
      micPopup.classList.remove("hidden");
      micPopupStatus.textContent = "Listening";
      micPopupSub.textContent = "Speak naturally; mid-thought pauses stay open";
    } catch {}
  });
  btnMicCancel.addEventListener("click", stopHandsFreeEngine);
  btnMicPause.addEventListener("click", () => {
    micPausedByUser = !micPausedByUser;
    micPopupStatus.textContent = micPausedByUser ? "Microphone paused" : "Listening";
  });

  // Mood Switcher + Ambient Streams & Loving Heart Stars
  const STUDY_CODE_SNIPPETS = [
    ["def dp(i, mask):", "  if i == n: return 1", "  return memo.get(mask, 0)"],
    ["async function planGoal(g) {", "  return adaptSteps(g);", "}"],
  ];
  function initAmbientBackgrounds() {
    ["ambientZoneLeft", "ambientZoneRight"].forEach((id, sIdx) => {
      const zone = $(id);
      if (!zone) return;
      zone.innerHTML = "";
      const partnerField = document.createElement("div");
      partnerField.className = "partner-ambient-field";
      for (let i = 0; i < 10; i++) {
        const star = document.createElement("div");
        star.className = "loving-heart-star";
        star.style.left = `${(10 + i * 17 + sIdx * 9) % 85}%`;
        star.style.top = `${8 + i * 9}%`;
        star.style.width = `${14 + (i % 4) * 2}px`;
        star.style.height = `${12 + (i % 4) * 2}px`;
        star.innerHTML = `<svg viewBox="0 0 28 24" aria-hidden="true"><path class="star-heart-core" d="M14 21.8C13.6 21.5 2.4 14.8 2.4 8.2C2.4 4.6 5.2 2.2 8.6 2.2C10.9 2.2 12.9 3.4 14.0 5.1C15.1 3.4 17.1 2.2 19.4 2.2C22.8 2.2 25.6 4.6 25.6 8.2C25.6 14.8 14.4 21.5 14 21.8Z"/></svg>`;
        partnerField.appendChild(star);
      }
      const studyField = document.createElement("div");
      studyField.className = "study-ambient-field";
      for (let col = 0; col < 2; col++) {
        const colEl = document.createElement("div");
        colEl.className = "code-stream-col";
        const track = document.createElement("div");
        track.className = "code-stream-track";
        const sn = STUDY_CODE_SNIPPETS[col % STUDY_CODE_SNIPPETS.length];
        [...sn, ...sn, ...sn].forEach((ln) => {
          const d = document.createElement("div");
          d.textContent = ln;
          track.appendChild(d);
        });
        colEl.appendChild(track);
        studyField.appendChild(colEl);
      }
      zone.appendChild(partnerField);
      zone.appendChild(studyField);
    });
  }
  initAmbientBackgrounds();

  btnMood.addEventListener("click", () => {
    if (isMoodMorphing) return;
    isMoodMorphing = true;
    currentMood = currentMood === "partner" ? "study" : "partner";
    document.documentElement.setAttribute("data-mood", currentMood);
    document.documentElement.setAttribute("data-theme", currentMood);
    btnMood.innerHTML = currentMood === "study" ? SVG_ICONS.book : SVG_ICONS.heart;
    renderChatForMode(currentMood);
    authFetch("/api/mood", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mood: currentMood }),
    }).catch(() => {});
    setTimeout(() => { isMoodMorphing = false; }, 600);
  });

  // Top-right Three-Dot Menu
  function setTopMenuOpen(open) {
    topMenuPopover.classList.toggle("hidden", !open);
    btnTopMenu.setAttribute("aria-expanded", String(open));
  }
  btnTopMenu.addEventListener("click", (e) => {
    e.stopPropagation();
    setTopMenuOpen(topMenuPopover.classList.contains("hidden"));
  });
  document.addEventListener("click", (e) => {
    if (!topMenuPopover.contains(e.target) && e.target !== btnTopMenu) setTopMenuOpen(false);
  });

  // -------------------------------------------------------------------------
  // Theme 7 Agent Modal: Memories CRUD + Goals/Progress + Proactive Plans
  // -------------------------------------------------------------------------
  function switchAgentTab(tab) {
    tabBtnMemories.classList.toggle("accent", tab === "memories");
    tabBtnGoals.classList.toggle("accent", tab === "goals");
    tabBtnProactive.classList.toggle("accent", tab === "proactive");
    tabBodyMemories.classList.toggle("hidden", tab !== "memories");
    tabBodyGoals.classList.toggle("hidden", tab !== "goals");
    tabBodyProactive.classList.toggle("hidden", tab !== "proactive");
    modalTabCaption.textContent =
      tab === "goals" ? "Goals & Adaptive Progress" : tab === "proactive" ? "Proactive Daily Plans" : "Memory Manager";
    if (tab === "memories") refreshMemories();
    if (tab === "goals") refreshGoals();
    if (tab === "proactive") refreshProactiveSuggestions();
  }

  tabBtnMemories.addEventListener("click", () => switchAgentTab("memories"));
  tabBtnGoals.addEventListener("click", () => switchAgentTab("goals"));
  tabBtnProactive.addEventListener("click", () => switchAgentTab("proactive"));
  btnSettings.addEventListener("click", () => {
    setTopMenuOpen(false);
    settingsModal.classList.remove("hidden");
    switchAgentTab("memories");
  });
  btnOpenGoalsMenu.addEventListener("click", () => {
    setTopMenuOpen(false);
    settingsModal.classList.remove("hidden");
    switchAgentTab("goals");
  });
  btnQuickApps.addEventListener("click", () => {
    setTopMenuOpen(false);
    quickAppsModal.classList.remove("hidden");
  });
  document.querySelectorAll("[data-close]").forEach((b) => {
    b.addEventListener("click", () => $(b.dataset.close)?.classList.add("hidden"));
  });

  function renderMemoriesList() {
    const q = String(memSearchInput.value || "").trim().toLowerCase();
    const filtered = cachedMemories.filter((m) => !q || m.content.toLowerCase().includes(q) || m.category.includes(q));
    savedNotesList.innerHTML = "";
    if (!filtered.length) {
      const empty = document.createElement("div");
      empty.className = "memory-paragraph";
      empty.textContent = "No remembered details here yet. Add a goal, preference, or habit above.";
      savedNotesList.appendChild(empty);
      return;
    }
    for (const mem of filtered) {
      const card = document.createElement("div");
      card.className = "memory-item-card";

      const head = document.createElement("div");
      head.className = "memory-item-head";
      const badge = document.createElement("span");
      badge.className = "memory-cat-badge";
      badge.textContent = mem.category;
      const actions = document.createElement("div");
      actions.className = "memory-item-actions";

      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "lock-btn-secondary proactive-btn";
      editBtn.textContent = editingMemoryId === mem.id ? "Cancel" : "Edit";
      editBtn.onclick = () => {
        editingMemoryId = editingMemoryId === mem.id ? null : mem.id;
        renderMemoriesList();
      };

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "lock-btn-secondary proactive-btn";
      delBtn.textContent = "Delete";
      delBtn.onclick = async () => {
        const res = await authFetch(`/api/memories/${encodeURIComponent(mem.id)}`, { method: "DELETE" });
        if (res.ok) refreshMemories();
      };

      actions.appendChild(editBtn);
      actions.appendChild(delBtn);
      head.appendChild(badge);
      head.appendChild(actions);
      card.appendChild(head);

      if (editingMemoryId === mem.id) {
        const wrap = document.createElement("div");
        wrap.className = "memory-edit-wrap";
        const catSel = document.createElement("select");
        catSel.className = "msg-input";
        ["goal", "preference", "habit", "fact", "progress"].forEach((c) => {
          const o = document.createElement("option");
          o.value = c;
          o.textContent = c;
          if (c === mem.category) o.selected = true;
          catSel.appendChild(o);
        });
        const txt = document.createElement("input");
        txt.type = "text";
        txt.className = "msg-input";
        txt.value = mem.content;
        const saveEditBtn = document.createElement("button");
        saveEditBtn.type = "button";
        saveEditBtn.className = "lock-btn-primary proactive-btn";
        saveEditBtn.textContent = "Save Changes";
        saveEditBtn.onclick = async () => {
          const res = await authFetch(`/api/memories/${encodeURIComponent(mem.id)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ category: catSel.value, content: txt.value.trim() }),
          });
          if (res.ok) {
            editingMemoryId = null;
            refreshMemories();
          }
        };
        wrap.appendChild(catSel);
        wrap.appendChild(txt);
        wrap.appendChild(saveEditBtn);
        card.appendChild(wrap);
      } else {
        const p = document.createElement("div");
        p.className = "memory-item-text";
        p.textContent = mem.content;
        card.appendChild(p);
      }

      savedNotesList.appendChild(card);
    }
  }

  async function refreshMemories() {
    const cat = memCategoryFilter.value;
    const res = await authFetch(`/api/memories${cat ? `?category=${encodeURIComponent(cat)}` : ""}`);
    if (!res.ok) return;
    const data = await res.json();
    cachedMemories = Array.isArray(data.memories) ? data.memories : [];
    renderMemoriesList();
  }

  memCategoryFilter.addEventListener("change", refreshMemories);
  memSearchInput.addEventListener("input", renderMemoriesList);
  btnSaveMem.addEventListener("click", async () => {
    const content = entryNewMem.value.trim();
    if (!content) return;
    const res = await authFetch("/api/memories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category: memAddCategory.value, content }),
    });
    if (res.ok) {
      entryNewMem.value = "";
      refreshMemories();
    }
  });

  async function refreshGoals() {
    const res = await authFetch("/api/goals");
    if (!res.ok) return;
    const data = await res.json();
    const goals = Array.isArray(data.goals) ? data.goals : [];
    goalsList.innerHTML = "";
    if (!goals.length) {
      const empty = document.createElement("div");
      empty.className = "memory-paragraph";
      empty.textContent = "No goals added yet. Create your first goal above so Vani can track progress and adapt your plan!";
      goalsList.appendChild(empty);
      return;
    }

    for (const g of goals) {
      const card = document.createElement("div");
      card.className = "goal-card";

      const head = document.createElement("div");
      head.className = "goal-head";
      const left = document.createElement("div");
      const dom = document.createElement("span");
      dom.className = "goal-domain-pill";
      dom.textContent = g.domain;
      const title = document.createElement("strong");
      title.style.marginLeft = "8px";
      title.textContent = `${g.title} (${g.progress_percent}%)`;
      left.appendChild(dom);
      left.appendChild(title);

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "lock-btn-secondary proactive-btn";
      delBtn.textContent = "Delete";
      delBtn.onclick = async () => {
        const r = await authFetch(`/api/goals/${encodeURIComponent(g.id)}`, { method: "DELETE" });
        if (r.ok) refreshGoals();
      };
      head.appendChild(left);
      head.appendChild(delBtn);
      card.appendChild(head);

      const track = document.createElement("div");
      track.className = "goal-progress-track";
      const fill = document.createElement("div");
      fill.className = "goal-progress-fill";
      fill.style.width = `${Math.max(0, Math.min(100, g.progress_percent || 0))}%`;
      track.appendChild(fill);
      card.appendChild(track);

      const plan = document.createElement("div");
      plan.className = "goal-plan-box";
      plan.textContent = `Adaptive Plan: ${g.current_plan || "Ready to start"}`;
      card.appendChild(plan);

      const logRow = document.createElement("div");
      logRow.className = "goal-log-row";
      const deltaInput = document.createElement("input");
      deltaInput.type = "number";
      deltaInput.className = "msg-input";
      deltaInput.value = "15";
      deltaInput.min = "-50";
      deltaInput.max = "100";
      const noteInput = document.createElement("input");
      noteInput.type = "text";
      noteInput.className = "msg-input";
      noteInput.placeholder = "What did you accomplish or struggle with?";
      const logBtn = document.createElement("button");
      logBtn.type = "button";
      logBtn.className = "lock-btn-primary proactive-btn";
      logBtn.textContent = "Log & Adapt";
      logBtn.onclick = async () => {
        const r = await authFetch(`/api/goals/${encodeURIComponent(g.id)}/progress`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            delta_percent: parseInt(deltaInput.value || "10", 10),
            note: noteInput.value.trim(),
            mood: currentMood,
          }),
        });
        if (r.ok) {
          refreshGoals();
          refreshProactiveSuggestions();
        }
      };
      logRow.appendChild(deltaInput);
      logRow.appendChild(noteInput);
      logRow.appendChild(logBtn);
      card.appendChild(logRow);

      if (Array.isArray(g.logs) && g.logs.length > 0) {
        const logsDiv = document.createElement("div");
        logsDiv.className = "goal-logs-list";
        logsDiv.textContent = `Recent log: ${g.logs[0].note} (${g.logs[0].delta_percent >= 0 ? "+" : ""}${g.logs[0].delta_percent}%)`;
        card.appendChild(logsDiv);
      }

      goalsList.appendChild(card);
    }
  }

  btnCreateGoal.addEventListener("click", async () => {
    const title = goalTitleInput.value.trim();
    if (!title) return;
    const res = await authFetch("/api/goals", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title,
        domain: goalDomainSelect.value,
        target_date: goalDateInput.value || null,
      }),
    });
    if (res.ok) {
      goalTitleInput.value = "";
      refreshGoals();
      refreshProactiveSuggestions(true);
    }
  });

  async function refreshProactiveSuggestions(forceRefresh = false) {
    const res = await authFetch(`/api/suggestions/proactive${forceRefresh ? "?refresh=1" : ""}`);
    if (!res.ok) return;
    const data = await res.json();
    const list = Array.isArray(data.suggestions) ? data.suggestions : [];
    const firstPending = list.find((s) => s.status === "pending");
    activeProactiveSuggestion = firstPending || null;

    if (firstPending) {
      proactiveBannerType.textContent = firstPending.suggestion_type.replace("_", " ");
      proactiveBannerTitle.textContent = firstPending.title;
      proactiveBannerMsg.textContent = firstPending.message;
      proactiveBanner.classList.remove("hidden");
    } else {
      proactiveBanner.classList.add("hidden");
    }

    if (proactiveList) {
      proactiveList.innerHTML = "";
      for (const s of list) {
        const card = document.createElement("div");
        card.className = "proactive-card";
        const h = document.createElement("div");
        h.className = "memory-item-head";
        const b = document.createElement("span");
        b.className = "memory-cat-badge";
        b.textContent = `${s.suggestion_type} • ${s.status}`;
        h.appendChild(b);
        card.appendChild(h);
        const title = document.createElement("strong");
        title.textContent = s.title;
        const msg = document.createElement("p");
        msg.className = "proactive-banner-msg";
        msg.textContent = s.message;
        card.appendChild(title);
        card.appendChild(msg);
        if (s.status === "pending") {
          const row = document.createElement("div");
          row.className = "proactive-banner-actions";
          const acc = document.createElement("button");
          acc.type = "button";
          acc.className = "lock-btn-primary proactive-btn";
          acc.textContent = "Accept Plan";
          acc.onclick = async () => {
            await authFetch(`/api/suggestions/${encodeURIComponent(s.id)}/respond`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "accept" }),
            });
            refreshProactiveSuggestions();
          };
          const dis = document.createElement("button");
          dis.type = "button";
          dis.className = "lock-btn-secondary proactive-btn";
          dis.textContent = "Dismiss";
          dis.onclick = async () => {
            await authFetch(`/api/suggestions/${encodeURIComponent(s.id)}/respond`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ action: "dismiss" }),
            });
            refreshProactiveSuggestions();
          };
          row.appendChild(acc);
          row.appendChild(dis);
          card.appendChild(row);
        }
        proactiveList.appendChild(card);
      }
    }
  }

  btnProactiveAccept.addEventListener("click", async () => {
    if (!activeProactiveSuggestion) return;
    await authFetch(`/api/suggestions/${encodeURIComponent(activeProactiveSuggestion.id)}/respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "accept" }),
    });
    proactiveBanner.classList.add("hidden");
    refreshProactiveSuggestions();
  });
  btnProactiveDismiss.addEventListener("click", async () => {
    if (!activeProactiveSuggestion) return;
    await authFetch(`/api/suggestions/${encodeURIComponent(activeProactiveSuggestion.id)}/respond`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "dismiss" }),
    });
    proactiveBanner.classList.add("hidden");
    refreshProactiveSuggestions();
  });
  btnRefreshProactive.addEventListener("click", () => refreshProactiveSuggestions(true));

  // -------------------------------------------------------------------------
  // Google OAuth 2.0 Sign-In Gate & Session Lifecycle
  // -------------------------------------------------------------------------
  function showGoogleLogin(msg = "") {
    isSessionReady = false;
    document.documentElement.dataset.locked = "true";
    googleLoginOverlay.classList.remove("hidden");
    if (msg) {
      loginErrorMsg.textContent = msg;
      loginErrorMsg.classList.remove("hidden");
    } else {
      loginErrorMsg.classList.add("hidden");
    }
  }

  function applyAuthenticatedUser(user) {
    currentUser = user;
    isSessionReady = true;
    document.documentElement.dataset.locked = "false";
    googleLoginOverlay.classList.add("hidden");
    loginErrorMsg.classList.add("hidden");

    if (menuUserProfile && user) {
      menuUserProfile.classList.remove("hidden");
      menuUserName.textContent = user.name || "Signed in";
      menuUserEmail.textContent = user.email || "";
      if (user.avatar_url) {
        menuUserAvatar.src = user.avatar_url;
        menuUserAvatar.classList.remove("hidden");
      } else {
        menuUserAvatar.classList.add("hidden");
      }
    }

    renderChatForMode(currentMood);
    refreshProactiveSuggestions();
    loadHistoryForModes();
  }

  async function loadHistoryForModes() {
    for (const m of ["study", "partner"]) {
      try {
        const res = await authFetch(`/api/history?mood=${m}`);
        if (!res.ok) continue;
        const data = await res.json();
        if (Array.isArray(data.items) && data.items.length > 0) {
          modeChats[m] = data.items.map((c) => ({
            sender: c.role === "assistant" ? "VANI" : (currentUser?.name || "You"),
            message: c.content,
            isVani: c.role === "assistant",
          }));
        }
      } catch {}
    }
    renderChatForMode(currentMood);
  }

  async function handleGoogleCredentialResponse(response) {
    try {
      const res = await authFetch("/api/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ credential: response.credential }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showGoogleLogin(data.error || "Google Sign-In verification failed.");
        return;
      }
      if (data.token) sessionBearerToken = data.token;
      applyAuthenticatedUser(data.user);
    } catch (err) {
      showGoogleLogin(`Could not reach Vani backend: ${err.message}`);
    }
  }

  async function initGoogleButton() {
    let clientId = String(window.VANI_GOOGLE_CLIENT_ID || "").trim();
    if (!clientId) {
      try {
        const cfgRes = await authFetch("/api/auth/config");
        if (cfgRes.ok) {
          const cfg = await cfgRes.json();
          clientId = String(cfg.googleClientId || "").trim();
        }
      } catch {}
    }
    if (!clientId) {
      loginConfigNote.textContent = "Backend GOOGLE_CLIENT_ID is not configured yet.";
      loginConfigNote.classList.remove("hidden");
      return;
    }
    const waitGsi = () => {
      if (window.google?.accounts?.id) {
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: handleGoogleCredentialResponse,
        });
        googleSignInBtnWrap.innerHTML = "";
        window.google.accounts.id.renderButton(googleSignInBtnWrap, {
          theme: "outline",
          size: "large",
          shape: "pill",
          text: "signin_with",
        });
      } else {
        setTimeout(waitGsi, 200);
      }
    };
    waitGsi();
  }

  btnHeaderLogout.addEventListener("click", async () => {
    setTopMenuOpen(false);
    stopAllResponseActivity();
    sessionBearerToken = "";
    currentUser = null;
    await authFetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    showGoogleLogin("Signed out cleanly.");
  });

  // Telemetry & Ping
  async function pollCloudHealth() {
    const start = performance.now();
    try {
      const res = await authFetch("/api/health");
      const ms = Math.round(performance.now() - start);
      if (pillPing) pillPing.textContent = `Ping ${ms} ms`;
      if (pillCloud && res.ok) pillCloud.textContent = "Cloud Synced";
    } catch {
      if (pillCloud) pillCloud.textContent = "Offline";
    }
  }
  if (navigator.getBattery) {
    navigator.getBattery().then((b) => {
      const upd = () => { if (pillBattery) pillBattery.textContent = `${Math.round(b.level * 100)}%`; };
      upd();
      b.addEventListener("levelchange", upd);
    }).catch(() => {});
  }

  window.VaniWebDebug = {
    getState: () => ({ isSessionReady, currentUser, currentMood, isMuted }),
    analyzeTranscriptTurnCompletion,
    scrollChatToBottom,
    applySessionTokenForTest(token, user) {
      sessionBearerToken = token;
      applyAuthenticatedUser(user);
    },
  };

  async function boot() {
    pollCloudHealth();
    setInterval(pollCloudHealth, 15000);
    await initGoogleButton();
    try {
      const meRes = await authFetch("/api/auth/me");
      if (meRes.ok) {
        const data = await meRes.json();
        if (data?.user) {
          applyAuthenticatedUser(data.user);
          return;
        }
      }
    } catch {}
    if (!isSessionReady) showGoogleLogin();
  }

  boot();
})();
