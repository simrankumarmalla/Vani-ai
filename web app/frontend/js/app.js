(() => {
  const $ = (id) => document.getElementById(id);

  const API_BASE = String(window.VANI_API_BASE_URL || "").trim().replace(/\/+$/, "");
  function apiUrl(route) {
    if (!route.startsWith("/")) return `${API_BASE}/${route}`;
    return `${API_BASE}${route}`;
  }

  let sessionBearerToken = "";
  let currentUser = null;
  let userConfig = null;
  let customModes = [
    { id: "mode_1", label: "Study", theme: "blue", tone: "Clear, focused, encouraging" },
    { id: "mode_2", label: "Life Partner", theme: "pink", tone: "Warm, affectionate, attentive" },
  ];
  let activeModeIndex = 0;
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

  let syncInFlightCount = 0;
  let lastSyncOk = true;
  let lastSyncCheckTimer = null;

  function isTrackedPersistenceRoute(url = "") {
    const clean = String(url || "").split("?")[0];
    return /^\/api\/(user\/config|memories|goals|suggestions|chat|voice-chat|mood|voice-toggle|history)\b/.test(clean);
  }

  function renderSyncPill(overrideState = null) {
    const pill = document.getElementById("pillCloud");
    if (!pill) return;
    let state = overrideState;
    if (!state) {
      if (typeof navigator !== "undefined" && navigator.onLine === false) state = "offline";
      else if (syncInFlightCount > 0) state = "syncing";
      else state = lastSyncOk ? "synced" : "offline";
    }
    pill.classList.remove("pill-syncing", "pill-offline");
    if (state === "syncing") {
      pill.textContent = "Syncing...";
      pill.classList.add("pill-syncing");
      pill.title = "Saving changes to cloud...";
    } else if (state === "offline" || state === "retry") {
      pill.textContent = "Offline";
      pill.classList.add("pill-offline");
      pill.title = "Sync unreachable — click to retry";
    } else {
      pill.textContent = "Synced";
      pill.title = "Cloud persistence synced (200 OK)";
    }
  }

  async function authFetch(url, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    if (sessionBearerToken) {
      headers.Authorization = `Bearer ${sessionBearerToken}`;
    }
    const trackSync = isTrackedPersistenceRoute(url);
    if (trackSync) {
      syncInFlightCount += 1;
      renderSyncPill("syncing");
    }
    try {
      const res = await fetch(apiUrl(url), Object.assign({}, options, {
        headers,
        credentials: "include",
      }));
      if (res.status === 401 && !String(url).startsWith("/api/auth/")) {
        showGoogleLogin("Session expired. Please sign in again.");
      }
      if (trackSync) {
        lastSyncOk = res.ok;
      }
      return res;
    } catch (err) {
      if (trackSync) {
        lastSyncOk = false;
      }
      throw err;
    } finally {
      if (trackSync) {
        syncInFlightCount = Math.max(0, syncInFlightCount - 1);
        renderSyncPill();
      }
    }
  }
  const apiFetch = authFetch;

  // DOM References
  const brandStatus = $("brandStatus");
  const avatarStateLabel = $("avatarStateLabel");
  const pillPing = $("pillPing");
  const pillVoice = $("pillVoice");
  const pillCloud = $("pillCloud");
  const pillBattery = $("pillBattery");
  const btnMood = $("btnMood");
  const moodBtnLabel = $("moodBtnLabel");
  const btnTopMenu = $("btnTopMenu");
  const topMenuPopover = $("topMenuPopover");
  const btnOpenConfigSettings = $("btnOpenConfigSettings");
  const btnSettings = $("btnSettings");
  const btnOpenGoalsMenu = $("btnOpenGoalsMenu");
  const btnQuickApps = $("btnQuickApps");
  const btnHeaderLogout = $("btnHeaderLogout");
  const menuUserProfile = $("menuUserProfile");
  const menuUserAvatar = $("menuUserAvatar");
  const menuUserName = $("menuUserName");
  const menuUserEmail = $("menuUserEmail");
  const thinkingTextEl = document.querySelector("#thinkingBar .thinking-text");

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
  const quickAppsGrid = $("quickAppsGrid");
  const btnOpenAllQuickApps = $("btnOpenAllQuickApps");
  const btnQuickAppsEdit = $("btnQuickAppsEdit");
  const tabBtnMemories = $("tabBtnMemories");
  const tabBtnGoals = $("tabBtnGoals");
  const tabBtnProactive = $("tabBtnProactive");
  const tabBtnAgentSettings = $("tabBtnAgentSettings");
  const tabBodyMemories = $("tabBodyMemories");
  const tabBodyGoals = $("tabBodyGoals");
  const tabBodyProactive = $("tabBodyProactive");
  const tabBodyAgentSettings = $("tabBodyAgentSettings");
  const modalTabCaption = $("modalTabCaption");

  const cfgSubTabPersona = $("cfgSubTabPersona");
  const cfgSubTabModes = $("cfgSubTabModes");
  const cfgSubTabApps = $("cfgSubTabApps");
  const cfgPanelPersona = $("cfgPanelPersona");
  const cfgPanelModes = $("cfgPanelModes");
  const cfgPanelApps = $("cfgPanelApps");
  const cfgAgentName = $("cfgAgentName");
  const cfgUserNickname = $("cfgUserNickname");
  const cfgTonePrompt = $("cfgTonePrompt");
  const cfgModesList = $("cfgModesList");
  const btnCfgAddMode = $("btnCfgAddMode");
  const cfgNewAppName = $("cfgNewAppName");
  const cfgNewAppUrl = $("cfgNewAppUrl");
  const btnCfgAddApp = $("btnCfgAddApp");
  const cfgQuickAppsList = $("cfgQuickAppsList");
  const cfgSaveFeedback = $("cfgSaveFeedback");
  const btnCfgReset = $("btnCfgReset");
  const btnCfgSave = $("btnCfgSave");
  const cfgAvatarPreview = $("cfgAvatarPreview");
  const cfgAvatarFileInput = $("cfgAvatarFileInput");
  const btnCfgAvatarUpload = $("btnCfgAvatarUpload");
  const btnCfgAvatarReset = $("btnCfgAvatarReset");

  const onboardingModal = $("onboardingModal");
  const onbStepIndicator = $("onbStepIndicator");
  const onbProgressFill = $("onbProgressFill");
  const onbErrorMsg = $("onbErrorMsg");
  const onbStep1 = $("onbStep1");
  const onbStep2 = $("onbStep2");
  const onbStep3 = $("onbStep3");
  const onbAgentName = $("onbAgentName");
  const onbUserNickname = $("onbUserNickname");
  const onbTonePrompt = $("onbTonePrompt");
  const onbModesList = $("onbModesList");
  const btnOnbAddMode = $("btnOnbAddMode");
  const onbNewAppName = $("onbNewAppName");
  const onbNewAppUrl = $("onbNewAppUrl");
  const btnOnbAddApp = $("btnOnbAddApp");
  const onbQuickAppsList = $("onbQuickAppsList");
  const btnOnbBack = $("btnOnbBack");
  const btnOnbNext = $("btnOnbNext");
  const btnOnbFinish = $("btnOnbFinish");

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
  const loginTitle = $("loginTitle");
  const loginSubtitle = $("loginSubtitle");
  const loginErrorMsg = $("loginErrorMsg");
  const loginSuccessMsg = $("loginSuccessMsg");
  const authMainView = $("authMainView");
  const btnGoogleContinue = $("btnGoogleContinue");
  const authTabLogin = $("authTabLogin");
  const authTabRegister = $("authTabRegister");
  const emailAuthForm = $("emailAuthForm");
  const authNameWrap = $("authNameWrap");
  const authNameInput = $("authNameInput");
  const authEmailInput = $("authEmailInput");
  const authPasswordInput = $("authPasswordInput");
  const authPasswordStrengthWrap = $("authPasswordStrengthWrap");
  const authStrengthFill = $("authStrengthFill");
  const authStrengthText = $("authStrengthText");
  const authPasswordConfirmWrap = $("authPasswordConfirmWrap");
  const authPasswordConfirmInput = $("authPasswordConfirmInput");
  const authForgotRow = $("authForgotRow");
  const btnAuthForgot = $("btnAuthForgot");
  const btnAuthPassToggle = $("btnAuthPassToggle");
  const btnAuthSubmit = $("btnAuthSubmit");
  const authSubmitSpinner = $("authSubmitSpinner");
  const authSubmitLabel = $("authSubmitLabel");
  const btnAuthSwitchHint = $("btnAuthSwitchHint");
  const authGoogleDivider = $("authGoogleDivider");
  const googleSignInBtnWrap = $("googleSignInBtnWrap");
  const forgotPasswordView = $("forgotPasswordView");
  const forgotStepRequest = $("forgotStepRequest");
  const forgotStepVerify = $("forgotStepVerify");
  const forgotEmailInput = $("forgotEmailInput");
  const btnSendResetOtp = $("btnSendResetOtp");
  const forgotSendSpinner = $("forgotSendSpinner");
  const resetOtpInput = $("resetOtpInput");
  const resetNewPassInput = $("resetNewPassInput");
  const btnResetPassToggle = $("btnResetPassToggle");
  const resetConfirmPassInput = $("resetConfirmPassInput");
  const btnConfirmResetPass = $("btnConfirmResetPass");
  const forgotResetSpinner = $("forgotResetSpinner");
  const btnAlreadyHaveCode = $("btnAlreadyHaveCode");
  const btnBackToAuth = $("btnBackToAuth");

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
  let pausedSpeechMode = null;
  let speechSimActive = false;
  let speechSimRaf = null;
  let speechWatchdogTimer = null;
  let activeAudioBlobUrl = null;
  let activeSpeechResolve = null;
  let activeCaptionWords = [];
  let activeSpokenText = "";
  let activeSpeechWordPtr = 0;
  let activeSpeechPlaybackPlan = null;
  let activeProactiveSuggestion = null;
  let cachedMemories = [];
  let editingMemoryId = null;

  function getActiveMode() {
    return customModes[activeModeIndex] || customModes[0] || {
      id: "mode_1",
      label: "Study",
      theme: "blue",
      tone: "Clear, focused, encouraging",
    };
  }

  function getAgentName() {
    return String(userConfig?.agent_name || "VANI").trim() || "VANI";
  }

  function getUserDisplayName() {
    const nick = String(userConfig?.user_nickname || "").trim();
    if (nick) return nick;
    return currentUser?.name || "You";
  }

  function setVaniStatus(label) {
    if (brandStatus) brandStatus.textContent = getAgentName();
    if (avatarStateLabel) avatarStateLabel.textContent = label;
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

  function updateVoicePill() {
    if (!pillVoice) return;
    pillVoice.classList.remove("pill-off");
    if (isMuted) {
      pillVoice.textContent = "Voice Off";
      pillVoice.classList.add("pill-off");
      pillVoice.title = "Voice output muted — click to enable";
    } else if (isSpeechPaused && (currentAudio || isVoicePlaybackActive)) {
      pillVoice.textContent = "Paused";
      pillVoice.title = "Speech paused — click to mute/unmute voice output";
    } else if (isSpeakingState || (currentAudio && !currentAudio.paused && !currentAudio.ended)) {
      pillVoice.textContent = "Speaking";
      pillVoice.title = "Speaking live — click to mute voice output";
    } else {
      pillVoice.textContent = "Voice On";
      pillVoice.title = "Voice ready — click to mute voice output";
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
    updateVoicePill();
  }

  function pushThinking(delta) {
    thinkingCount = Math.max(0, thinkingCount + delta);
    const show = thinkingCount > 0;
    thinkingBar.classList.toggle("hidden", !show);
    thinkingBar.dataset.indicator = currentMood === "partner" ? "heart" : "book";
    if (thinkingTextEl) thinkingTextEl.textContent = `${getAgentName()} is thinking...`;
    window.vaniAvatar?.setThinking(show);
    syncComposerState();
    scrollChatToBottom(false);
    setVaniStatus(show ? "Thinking..." : (handsFreeActive ? "Listening" : "Online"));
  }

  let modeChats = {};
  let activeTimerHandles = [];

  function showBlockedPopupHelper(actions = []) {
    const blocked = (Array.isArray(actions) ? actions : []).filter(
      (a) => a && a.type === "open_url" && /^https?:\/\//i.test(String(a.url || ""))
    );
    if (!blocked.length || !chatScroll) return;
    const notice = document.createElement("div");
    notice.className = "chat-row vani";
    const bubble = document.createElement("div");
    bubble.className = "chat-bubble";
    const hdr = document.createElement("div");
    hdr.className = "bubble-header";
    hdr.textContent = `${getAgentName()} — Popup Notice`;
    const body = document.createElement("div");
    body.className = "bubble-body";
    body.textContent = "Your browser blocked the new tab. Click directly below to open:";
    const actRow = document.createElement("div");
    actRow.className = "chat-action-row";
    for (const act of blocked) {
      const a = document.createElement("a");
      a.className = "chat-action-chip";
      a.href = act.url;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.textContent = `Open ${act.name || "Link"}`;
      actRow.appendChild(a);
    }
    bubble.appendChild(hdr);
    bubble.appendChild(body);
    bubble.appendChild(actRow);
    notice.appendChild(bubble);
    chatScroll.appendChild(notice);
    scrollChatToBottom(true);
  }

  function executeBrowserActions(actions = []) {
    const list = (Array.isArray(actions) ? actions : []).filter(
      (a) => a && a.type === "open_url" && /^https?:\/\//i.test(String(a.url || "").trim())
    );
    const results = [];
    let blockedNoticeShown = false;
    list.forEach((act, idx) => {
      const rawUrl = String(act.url || "").trim();
      const attemptOpen = () => {
        let win = null;
        try {
          win = window.open(rawUrl, "_blank", "noopener,noreferrer");
        } catch {
          win = null;
        }
        const blocked = !win || win.closed || typeof win.closed === "undefined";
        results.push({ name: act.name || "Link", url: rawUrl, blocked });
        if (blocked && !blockedNoticeShown) {
          blockedNoticeShown = true;
          showBlockedPopupHelper(list.slice(idx));
        }
      };
      if (idx === 0) {
        attemptOpen();
      } else {
        setTimeout(attemptOpen, idx * 250);
      }
    });
    return results;
  }

  function handleWebStudyTimer(timer) {
    if (!timer || !timer.minutes) return;
    const ms = Math.max(1000, Math.min(180 * 60 * 1000, Number(timer.minutes) * 60 * 1000));
    const topic = String(timer.topic || "Focus Session").trim();
    const id = setTimeout(() => {
      const doneMsg = `Focus timer complete! Great job finishing ${timer.minutes} minutes on "${topic}".`;
      addChatBubble(getAgentName(), doneMsg, true, getActiveMode().id);
      if (!isMuted) {
        playVoiceReply(doneMsg).catch(() => {});
      }
    }, ms);
    activeTimerHandles.push(id);
  }

  function addChatBubble(sender, message, isVani = true, modeId = getActiveMode().id, { actions = [] } = {}) {
    const cleanMsg = String(message || "").trim();
    if (!cleanMsg) return;
    const key = modeId || "mode_1";
    if (!Array.isArray(modeChats[key])) modeChats[key] = [];
    const displaySender = isVani ? getAgentName() : (sender || getUserDisplayName());
    const safeActions = Array.isArray(actions)
      ? actions.filter((a) => a && a.type === "open_url" && /^https?:\/\//i.test(String(a.url || "")))
      : [];
    modeChats[key].push({ sender: displaySender, message: cleanMsg, isVani, actions: safeActions });
    if (key !== getActiveMode().id) return;
    const row = document.createElement("div");
    row.className = `chat-row ${isVani ? "vani" : "simran"}`;
    const bubble = document.createElement("div");
    bubble.className = "chat-bubble";
    const hdr = document.createElement("div");
    hdr.className = "bubble-header";
    hdr.textContent = displaySender;
    const body = document.createElement("div");
    body.className = "bubble-body";
    body.textContent = cleanMsg;
    bubble.appendChild(hdr);
    bubble.appendChild(body);
    if (safeActions.length > 0) {
      const actRow = document.createElement("div");
      actRow.className = "chat-action-row";
      for (const act of safeActions) {
        const a = document.createElement("a");
        a.className = "chat-action-chip";
        a.href = act.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        a.textContent = `Open ${act.name || "Link"}`;
        actRow.appendChild(a);
      }
      bubble.appendChild(actRow);
    }
    const meta = document.createElement("div");
    meta.className = "bubble-meta";
    const t = document.createElement("span");
    t.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    meta.appendChild(t);
    bubble.appendChild(meta);
    row.appendChild(bubble);
    chatScroll.appendChild(row);
    scrollChatToBottom(true);
  }

  function renderChatForMode(modeId = getActiveMode().id) {
    chatScroll.innerHTML = "";
    const active = customModes.find((m) => m.id === modeId) || getActiveMode();
    const key = active.id || "mode_1";
    const list = modeChats[key] || [];
    if (!list.length) {
      const nick = String(userConfig?.user_nickname || "").trim();
      const greetTarget = nick ? `, ${nick}` : "";
      const greeting = active.theme === "pink"
        ? `Hey${greetTarget}! ${active.label} mode is ready. Tell me what is on your mind today.`
        : `${active.label} mode ready${greetTarget}! Share your goals, habits, or questions.`;
      addChatBubble(getAgentName(), greeting, true, key);
      return;
    }
    for (const item of list) {
      const row = document.createElement("div");
      row.className = `chat-row ${item.isVani ? "vani" : "simran"}`;
      const bubble = document.createElement("div");
      bubble.className = "chat-bubble";
      const hdr = document.createElement("div");
      hdr.className = "bubble-header";
      hdr.textContent = item.isVani ? getAgentName() : (item.sender || getUserDisplayName());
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
  let preferredSpeechVoicesLoaded = false;
  function warmSpeechVoices() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return [];
    const list = window.speechSynthesis.getVoices?.() || [];
    if (list.length > 0) preferredSpeechVoicesLoaded = true;
    return list;
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    warmSpeechVoices();
    try {
      window.speechSynthesis.addEventListener?.("voiceschanged", warmSpeechVoices);
    } catch {}
  }

  function pickPreferredFemaleVoice() {
    const voices = warmSpeechVoices();
    if (!voices.length) return null;
    const preferredPatterns = [
      /Microsoft Neerja/i,
      /Microsoft Heera/i,
      /Microsoft Zira/i,
      /Microsoft Aria/i,
      /Microsoft Jenny/i,
      /Google UK English Female/i,
      /Google हिन्दी/i,
      /Samantha|Karen|Victoria|Moira|Tessa/i,
      /\b(female|woman|girl|zira|neerja|aria|jenny|natasha|samantha)\b/i,
    ];
    for (const rx of preferredPatterns) {
      const match = voices.find((v) => rx.test(v.name || ""));
      if (match) return match;
    }
    return voices.find((v) => /^en-(IN|GB|US)/i.test(v.lang || "")) || voices[0];
  }

  function cleanTextForBrowserSpeech(text) {
    return String(text || "")
      .replace(/\[\s*(warm|excited|soft|thoughtful|playful|calm|sad|study|focused|neutral)\s*\]/gi, " ")
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\[([^\]]+)\]\([^\)]+\)/g, "$1")
      .replace(/https?:\/\/\S+|www\.\S+/g, "link")
      .replace(/[\u{1F600}-\u{1F64F}\u{1F300}-\u{1F5FF}\u{1F680}-\u{1F6FF}\u{1F1E0}-\u{1F1FF}\u{2600}-\u{27BF}\u{1F900}-\u{1F9FF}\u{1FA70}-\u{1FAFF}\uFE0F\u200D]+/gu, " ")
      .replace(/[—–]/g, "... ")
      .replace(/[#*_~>]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function ensureAudioUnlocked() {
    warmSpeechVoices();
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === "suspended") {
      return audioCtx.resume().catch(() => {});
    }
    return Promise.resolve();
  }
  const unlockOnGesture = () => {
    ensureAudioUnlocked();
  };
  document.addEventListener("pointerdown", unlockOnGesture, { once: true, passive: true });
  document.addEventListener("keydown", unlockOnGesture, { once: true, passive: true });

  function renderCaptions(words, activeIdx) {
    captionWords.innerHTML = "";
    if (!words || !words.length) {
      const s = document.createElement("span");
      s.className = "word-upcoming";
      const nick = String(userConfig?.user_nickname || "").trim();
      s.textContent = nick ? `Waiting for your voice, ${nick}...` : "Waiting for your voice...";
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

  function clearSpeechWatchdog() {
    if (speechWatchdogTimer) {
      clearTimeout(speechWatchdogTimer);
      speechWatchdogTimer = null;
    }
  }

  function stopSpeaking() {
    speechEpoch += 1;
    clearSpeechWatchdog();
    speechSimActive = false;
    pausedSpeechMode = null;
    isVoicePlaybackActive = false;
    isSpeechPaused = false;
    audioUsesAnalyser = false;
    if (speechSimRaf) {
      cancelAnimationFrame(speechSimRaf);
      speechSimRaf = null;
    }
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
    if (threeHeartBgEl) {
      threeHeartBgEl.style.setProperty("--heart-audio-pulse", "0");
    }
    setSpeakingActiveState(false);
    window.vaniAvatar?.setExpression?.(currentMood === "partner" ? "warm" : "focused");
    if (btnStopSpeaking) btnStopSpeaking.innerHTML = SVG_ICONS.pause;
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
    if (expectedEpoch !== speechEpoch) return false;
    return new Promise((resolve) => {
      activeSpeechResolve = resolve;
      pausedSpeechMode = "audio";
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
      let settled = false;
      const finish = (playedOk = true) => {
        if (settled) return;
        settled = true;
        clearSpeechWatchdog();
        if (currentAudio === audio) stopSpeaking();
        resolve(playedOk);
      };
      audio.onplay = () => {
        if (currentAudio !== audio || expectedEpoch !== speechEpoch) return;
        setVaniStatus("Speaking");
        window.VaniLipSync?.startUtterance(activeSpokenText);
        setSpeakingActiveState(true);
        speechWatchdogTimer = setTimeout(() => finish(true), 35000);
        requestAnimationFrame(pumpAnalyser);
      };
      audio.onended = () => finish(true);
      audio.onerror = () => finish(false);
      audio.play().catch(() => finish(false));
    });
  }

  async function speakWithBrowserTts(text, expectedEpoch) {
    const clean = cleanTextForBrowserSpeech(text);
    if (expectedEpoch !== speechEpoch || !clean) return;
    if (!("speechSynthesis" in window) || typeof window.SpeechSynthesisUtterance !== "function") {
      stopSpeaking();
      return;
    }
    // Wait briefly after speechSynthesis.cancel() inside stopSpeaking() to avoid Chrome silent utterance drop
    await new Promise((r) => setTimeout(r, 45));
    if (expectedEpoch !== speechEpoch) return;

    await new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearSpeechWatchdog();
        if (expectedEpoch === speechEpoch) stopSpeaking();
        resolve();
      };
      activeSpeechResolve = finish;
      pausedSpeechMode = "speechSynthesis";
      speechSimActive = true;

      const utter = new SpeechSynthesisUtterance(clean);
      const chosenVoice = pickPreferredFemaleVoice();
      if (chosenVoice) {
        try {
          if (typeof window.SpeechSynthesisVoice === "undefined" || chosenVoice instanceof window.SpeechSynthesisVoice) {
            utter.voice = chosenVoice;
          }
        } catch {}
        utter.lang = chosenVoice.lang || "en-IN";
      } else {
        utter.lang = "en-IN";
      }
      utter.rate = currentMood === "partner" ? 0.99 : 1.02;
      utter.pitch = currentMood === "partner" ? 1.08 : 1.03;

      let wordPtr = 0;
      const startSimLoop = () => {
        if (expectedEpoch !== speechEpoch || !speechSimActive) return;
        setVaniStatus("Speaking");
        window.VaniLipSync?.startUtterance(clean);
        setSpeakingActiveState(true);
        const startedAt = performance.now();
        const pumpSim = (now) => {
          if (expectedEpoch !== speechEpoch || !speechSimActive) return;
          if (!isSpeechPaused) {
            const t = (now - startedAt) / 1000;
            const sim = Math.max(0.22, Math.min(0.68, 0.44 + 0.20 * Math.sin(t * 14.5) + 0.08 * Math.cos(t * 23.0)));
            const lip = window.VaniLipSync?.tick({ simSpeechLevel: sim });
            window.vaniAudioLevel = lip ? lip.audioLevel : sim;
            if (threeHeartBgEl && isSpeakingState) {
              threeHeartBgEl.style.setProperty("--heart-audio-pulse", (window.vaniAudioLevel * 0.055).toFixed(4));
            }
          }
          speechSimRaf = requestAnimationFrame(pumpSim);
        };
        if (speechSimRaf) cancelAnimationFrame(speechSimRaf);
        speechSimRaf = requestAnimationFrame(pumpSim);
      };

      utter.onstart = () => startSimLoop();
      utter.onboundary = () => {
        if (expectedEpoch !== speechEpoch) return;
        wordPtr = Math.min(Math.max(0, activeCaptionWords.length - 1), wordPtr + 1);
        activeSpeechWordPtr = wordPtr;
        renderCaptions(activeCaptionWords, wordPtr);
      };
      utter.onend = finish;
      utter.onerror = finish;
      speechWatchdogTimer = setTimeout(finish, Math.max(12000, Math.min(40000, clean.length * 140)));

      try {
        window.speechSynthesis.speak(utter);
        startSimLoop();
      } catch {
        finish();
      }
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
        body: JSON.stringify({ text, tone, mood: currentMood, modeId: getActiveMode().id }),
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

  function extractExpressionFromCue(text = "", tones = []) {
    const firstTone = String(Array.isArray(tones) && tones[0] ? tones[0] : "").toLowerCase();
    const cueMatch = String(text || "").match(/^\s*\[(warm|excited|thoughtful|soft|playful|focused)\]/i);
    const detected = (cueMatch && cueMatch[1].toLowerCase()) || firstTone;
    if (detected && ["warm", "excited", "thoughtful", "soft", "playful", "focused"].includes(detected)) {
      return detected;
    }
    return currentMood === "partner" ? "warm" : "focused";
  }

  async function playVoiceReply(text, audioB64, mime, fallback, extra = [], tones = []) {
    if (isMuted || !text) return;
    stopSpeaking();
    const myEpoch = speechEpoch;
    isVoicePlaybackActive = true;
    activeSpokenText = text;
    activeCaptionWords = cleanTextForBrowserSpeech(text).split(/\s+/).filter(Boolean);
    renderCaptions(activeCaptionWords, 0);
    window.vaniAvatar?.setExpression?.(extractExpressionFromCue(text, tones));

    try {
      let primaryUrl = audioB64 ? base64ToBlobUrl(audioB64, mime || "audio/mpeg") : null;
      if (!primaryUrl && !fallback) {
        primaryUrl = await fetchSpeakBlobUrl(text, myEpoch, tones[0] || "");
      }
      if (myEpoch !== speechEpoch) return;

      if (primaryUrl) {
        activeAudioBlobUrl = primaryUrl;
        const restTasks = extra.map((s, i) => fetchSpeakBlobUrl(s, myEpoch, tones[i] || ""));
        const played = await playAudioUrl(primaryUrl, text, myEpoch);
        if (!played && myEpoch === speechEpoch) {
          await speakWithBrowserTts(text, myEpoch);
          return;
        }
        for (let i = 0; i < restTasks.length; i++) {
          if (myEpoch !== speechEpoch) return;
          const u = await restTasks[i];
          if (!u || myEpoch !== speechEpoch) {
            if (!u && myEpoch === speechEpoch) {
              await speakWithBrowserTts(extra.slice(i).join(" "), myEpoch);
            }
            break;
          }
          activeAudioBlobUrl = u;
          await playAudioUrl(u, extra[i], myEpoch);
        }
        return;
      }

      await speakWithBrowserTts(text, myEpoch);
    } finally {
      if (myEpoch === speechEpoch && !isSpeechPaused) {
        isVoicePlaybackActive = false;
        setSpeakingActiveState(false);
      }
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

  function openQuickAppsListInBrowser(apps) {
    const list = Array.isArray(apps) ? apps : [];
    let opened = 0;
    list.forEach((app, idx) => {
      if (!app?.url || !/^https?:\/\//i.test(app.url)) return;
      opened += 1;
      setTimeout(() => {
        try { window.open(app.url, "_blank", "noopener,noreferrer"); } catch {}
      }, idx * 200);
    });
    return opened;
  }

  // Send message handler
  async function sendMessage() {
    if (isResponseBusy()) return;
    const text = entryMsg.value.trim();
    const att = attachedFile ? { ...attachedFile } : null;
    if (!text && !att) return;
    ensureAudioUnlocked();

    const active = getActiveMode();
    const turnModeId = active.id;
    const turnMood = currentMood;
    const myEpoch = responseEpoch;
    entryMsg.value = "";
    attachedFile = null;
    attachChip.classList.add("hidden");
    addChatBubble(getUserDisplayName(), text || `[Attached ${att.name}]`, false, turnModeId);

    pushThinking(1);
    activeTurnAbort = new AbortController();
    try {
      const res = await authFetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          mood: turnMood,
          modeId: turnModeId,
          attachment: att,
          speak: !isMuted,
        }),
        signal: activeTurnAbort.signal,
      });
      const data = await res.json();
      pushThinking(-1);
      if (myEpoch !== responseEpoch) return;
      const reply = data.reply || "I am right here with you!";
      const actions = Array.isArray(data.actions) ? data.actions : [];
      addChatBubble(getAgentName(), reply, true, turnModeId, { actions });
      if (actions.length) executeBrowserActions(actions);
      if (data.timer) handleWebStudyTimer(data.timer);
      if (!isMuted && (data.audioBase64 || data.audioFallback || reply)) {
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
        addChatBubble(getAgentName(), `Could not reach backend: ${err.message}`, true, turnModeId);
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
  async function toggleVoiceOutput() {
    isMuted = !isMuted;
    btnVoiceToggle.innerHTML = isMuted ? SVG_ICONS.volumeOff : SVG_ICONS.volumeOn;
    if (isMuted) stopSpeaking();
    updateVoicePill();
    authFetch("/api/voice-toggle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ muted: isMuted }),
    }).catch(() => {});
  }
  btnVoiceToggle.addEventListener("click", toggleVoiceOutput);
  pillVoice?.addEventListener("click", toggleVoiceOutput);

  btnStopSpeaking.addEventListener("click", () => {
    if (pausedSpeechMode === "speechSynthesis" && "speechSynthesis" in window) {
      if (!isSpeechPaused && window.speechSynthesis.speaking) {
        isSpeechPaused = true;
        try { window.speechSynthesis.pause(); } catch {}
        btnStopSpeaking.innerHTML = SVG_ICONS.play;
        window.VaniLipSync?.stop();
        setSpeakingActiveState(false);
      } else if (isSpeechPaused) {
        isSpeechPaused = false;
        try { window.speechSynthesis.resume(); } catch {}
        btnStopSpeaking.innerHTML = SVG_ICONS.pause;
        setSpeakingActiveState(true);
      }
      updateVoicePill();
      return;
    }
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
    updateVoicePill();
  });

  // Hands-free mic (Full VAD + MediaRecorder + /api/voice-chat + SpeechRecognition + Barge-In)
  let handsFreeActive = false;
  let micPausedByUser = false;
  let micStream = null;
  let micAnalyser = null;
  let micTimeData = null;
  let micFreqData = null;
  let mediaRecorder = null;
  let recordedChunks = [];
  let vadRafId = null;
  let isProcessingVoiceTurn = false;
  let voiceTurnSeq = 0;
  let activeVoiceAbort = null;
  let ambientFloor = 0.016;
  let calibratingUntil = 0;
  let calibrationSamples = [];
  let speechDetected = false;
  let speechStartedAt = 0;
  let silenceStartedAt = 0;
  let peakUtteranceRms = 0;
  let consecutiveBargeFrames = 0;
  let interimSpeechText = "";
  let recognitionRef = null;
  let recognitionRestartTimer = null;
  let recognitionRetryMs = 300;

  function analyzeTranscriptTurnCompletion(rawInterim = "", { speechDurationMs = 0 } = {}) {
    const clean = String(rawInterim || "").trim();
    const rx = /(?:\b(?:um+|uh+|hmm+|like|so|and|but|or|because|matlab|toh)\s*(?:\.\.\.|,)?|[,\-—]|\.\.\.)$/i;
    if (clean && rx.test(clean)) return { isMidThought: true, silenceHoldMs: 1450 };
    if (clean && (/[.?!]$/.test(clean) || clean.split(/\s+/).length >= 3)) return { isMidThought: false, silenceHoldMs: 420 };
    if (speechDurationMs > 0 && speechDurationMs < 650) return { isMidThought: true, silenceHoldMs: 1250 };
    return { isMidThought: false, silenceHoldMs: 440 };
  }

  function getMicVocalBandEnergy() {
    if (!micAnalyser || !micFreqData || !audioCtx) return 0;
    micAnalyser.getByteFrequencyData(micFreqData);
    const binHz = audioCtx.sampleRate / micAnalyser.fftSize;
    const minBin = Math.max(1, Math.floor(250 / binHz));
    const maxBin = Math.min(micFreqData.length - 1, Math.ceil(3500 / binHz));
    let sum = 0;
    let count = 0;
    for (let i = minBin; i <= maxBin; i++) {
      sum += micFreqData[i];
      count += 1;
    }
    return count ? sum / (count * 255) : 0;
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result || "").split(",")[1] || "");
      r.onerror = reject;
      r.readAsDataURL(blob);
    });
  }

  function startWebSpeechRecognizer() {
    if (!handsFreeActive || micPausedByUser || recognitionRef) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    try {
      const rec = new SR();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = "en-IN";
      recognitionRef = rec;
      rec.onstart = () => { recognitionRetryMs = 300; };
      rec.onresult = (ev) => {
        recognitionRetryMs = 300;
        const last = ev?.results?.[ev.results.length - 1];
        const txt = last?.[0]?.transcript || "";
        if (txt.trim()) interimSpeechText = txt.trim();
      };
      rec.onerror = (ev) => {
        const c = String(ev?.error || "").toLowerCase();
        if (c === "not-allowed" || c === "service-not-allowed") return;
        recognitionRetryMs = Math.min(800, Math.max(300, Math.round(recognitionRetryMs * 1.6)));
      };
      rec.onend = () => {
        if (handsFreeActive && !micPausedByUser && recognitionRef === rec) {
          recognitionRestartTimer = setTimeout(() => {
            recognitionRestartTimer = null;
            if (handsFreeActive && !micPausedByUser && recognitionRef === rec) {
              try { rec.start(); } catch {}
            }
          }, recognitionRetryMs);
        }
      };
      rec.start();
    } catch {}
  }

  function stopWebSpeechRecognizer() {
    if (recognitionRestartTimer) {
      clearTimeout(recognitionRestartTimer);
      recognitionRestartTimer = null;
    }
    if (recognitionRef) {
      const old = recognitionRef;
      recognitionRef = null;
      try { old.onend = null; old.stop(); } catch {}
    }
  }

  function triggerVoiceBargeIn() {
    const hadAudio = isVoicePlaybackActive || Boolean(currentAudio);
    if (hadAudio) {
      const activeMode = getActiveMode();
      authFetch("/api/voice-interrupt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ spokenPrefix: activeSpokenText, modeId: activeMode.id, mood: currentMood }),
      }).catch(() => {});
    }
    speechEpoch += 1;
    stopSpeaking();
    if (handsFreeActive && !micPausedByUser && !isProcessingVoiceTurn) {
      micPopupStatus.textContent = "Listening to you...";
      startUtteranceRecorder({ alreadySpeaking: true });
    }
  }

  async function processRecordedUtterance(blob, forceSend = false) {
    const minBytes = forceSend ? 400 : 2500;
    if (!handsFreeActive || !blob || blob.size < minBytes) {
      if (handsFreeActive && !currentAudio) startUtteranceRecorder();
      return;
    }
    if (activeVoiceAbort) {
      try { activeVoiceAbort.abort(); } catch {}
    }
    const mySeq = ++voiceTurnSeq;
    const ctrl = new AbortController();
    activeVoiceAbort = ctrl;
    isProcessingVoiceTurn = true;
    const active = getActiveMode();
    const turnModeId = active.id;
    const turnMood = currentMood;
    const myEpoch = responseEpoch;
    interimSpeechText = "";
    micPopupStatus.textContent = "Processing voice...";
    pushThinking(1);

    try {
      const b64 = await blobToBase64(blob);
      if (mySeq !== voiceTurnSeq || ctrl.signal.aborted) return;
      const timer = setTimeout(() => { try { ctrl.abort(); } catch {} }, 32000);
      let res;
      try {
        res = await authFetch("/api/voice-chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            audioBase64: b64,
            mimeType: blob.type || "audio/webm",
            mood: turnMood,
            modeId: turnModeId,
            speak: !isMuted,
          }),
          signal: ctrl.signal,
        });
      } finally {
        clearTimeout(timer);
      }
      const data = await res.json();
      pushThinking(-1);
      if (myEpoch !== responseEpoch || mySeq !== voiceTurnSeq) return;
      if (data.silence || data.timedOut) {
        micPopupStatus.textContent = "Listening";
        return;
      }
      if (data.heard) {
        addChatBubble(getUserDisplayName(), data.heard, false, turnModeId);
      }
      const reply = data.reply || "I am right here with you!";
      const actions = Array.isArray(data.actions) ? data.actions : [];
      addChatBubble(getAgentName(), reply, true, turnModeId, { actions });
      if (actions.length) executeBrowserActions(actions);
      if (data.timer) handleWebStudyTimer(data.timer);
      if (!isMuted && (data.audioBase64 || data.audioFallback || reply)) {
        micPopupStatus.textContent = `${getAgentName()} is speaking...`;
        await playVoiceReply(
          reply,
          data.audioBase64 || null,
          data.audioMime || "audio/mpeg",
          data.audioFallback === true,
          data.remainingSentences || [],
          data.remainingSentenceTones || []
        );
      }
      refreshProactiveSuggestions();
    } catch {
      pushThinking(-1);
      micPopupStatus.textContent = "Listening";
    } finally {
      if (mySeq === voiceTurnSeq) {
        if (activeVoiceAbort === ctrl) activeVoiceAbort = null;
        isProcessingVoiceTurn = false;
      }
      if (handsFreeActive && !micPausedByUser && mySeq === voiceTurnSeq && !currentAudio) {
        micPopupStatus.textContent = "Listening";
        startUtteranceRecorder();
      }
    }
  }

  function startUtteranceRecorder({ alreadySpeaking = false } = {}) {
    if (!handsFreeActive || micPausedByUser || !micStream || isProcessingVoiceTurn || currentAudio) return;
    if (mediaRecorder && mediaRecorder.state === "recording") {
      try { mediaRecorder.stop(); } catch {}
    }
    const chosenMime = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"].find((m) => MediaRecorder.isTypeSupported(m)) || "";
    recordedChunks = [];
    speechDetected = Boolean(alreadySpeaking);
    let onsetMs = alreadySpeaking ? 220 : 0;
    let totalSpeechMs = alreadySpeaking ? 220 : 0;
    peakUtteranceRms = alreadySpeaking ? 0.08 : 0;
    speechStartedAt = alreadySpeaking ? performance.now() : 0;
    silenceStartedAt = 0;
    consecutiveBargeFrames = 0;
    interimSpeechText = "";
    let lastTs = performance.now();
    let discard = false;
    let forceSend = false;
    const captureStartedAt = performance.now();

    mediaRecorder = chosenMime ? new MediaRecorder(micStream, { mimeType: chosenMime }) : new MediaRecorder(micStream);
    mediaRecorder._markDiscard = () => { discard = true; };
    mediaRecorder._markForceSend = () => { forceSend = true; };
    mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) recordedChunks.push(e.data); };
    mediaRecorder.onstop = () => {
      if (!handsFreeActive || discard) return;
      const valid = forceSend || (speechDetected && totalSpeechMs >= 350 && peakUtteranceRms >= Math.max(0.055, ambientFloor * 3.0));
      if (!valid) {
        startUtteranceRecorder();
        return;
      }
      processRecordedUtterance(new Blob(recordedChunks, { type: mediaRecorder.mimeType || "audio/webm" }), forceSend);
    };
    mediaRecorder.start(250);
    if (vadRafId) cancelAnimationFrame(vadRafId);

    const monitor = () => {
      if (!handsFreeActive) return;
      vadRafId = requestAnimationFrame(monitor);
      const now = performance.now();
      const dt = Math.min(80, Math.max(1, now - lastTs));
      lastTs = now;
      if (micPausedByUser || !micAnalyser || !micTimeData) return;

      micAnalyser.getByteTimeDomainData(micTimeData);
      let sum = 0;
      for (let i = 0; i < micTimeData.length; i++) {
        const v = (micTimeData[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / micTimeData.length);
      const vocalBand = getMicVocalBandEnergy();

      if (now < calibratingUntil) {
        calibrationSamples.push(rms);
        micPopupStatus.textContent = "Calibrating room noise...";
        if (calibrationSamples.length) {
          const sorted = [...calibrationSamples].sort((a, b) => a - b);
          ambientFloor = Math.max(0.014, Math.min(0.065, (sorted[Math.floor(sorted.length * 0.5)] || 0.015) * 1.2));
        }
        return;
      }

      if ((currentAudio || isVoicePlaybackActive) && !isProcessingVoiceTurn) {
        if (rms > Math.max(0.068, ambientFloor * 3.6) && vocalBand > 0.135) {
          consecutiveBargeFrames += 1;
          if (consecutiveBargeFrames >= 3) {
            consecutiveBargeFrames = 0;
            triggerVoiceBargeIn();
          }
        } else {
          consecutiveBargeFrames = Math.max(0, consecutiveBargeFrames - 1);
        }
        return;
      }
      consecutiveBargeFrames = 0;
      if (isProcessingVoiceTurn) return;

      const startThresh = Math.max(0.052, ambientFloor * 3.0);
      const contThresh = Math.max(0.032, ambientFloor * 2.0);
      const activeThresh = speechDetected ? contThresh : startThresh;
      const isVoice = rms > activeThresh && vocalBand > 0.105;

      if (!speechDetected && rms < startThresh) {
        ambientFloor = Math.max(0.012, Math.min(0.065, ambientFloor * 0.985 + rms * 0.015));
      }
      if (isVoice) {
        onsetMs += dt;
        silenceStartedAt = 0;
        window.vaniAvatar?.setAttentiveListening?.(true);
        if (!speechDetected && onsetMs >= 180) {
          speechDetected = true;
          speechStartedAt = now;
          totalSpeechMs = onsetMs;
          peakUtteranceRms = rms;
        } else if (speechDetected) {
          totalSpeechMs += dt;
          peakUtteranceRms = Math.max(peakUtteranceRms, rms);
        }
        if (speechDetected) {
          micPopupStatus.textContent = "Listening: Hearing you";
          if (now - speechStartedAt >= 13000 && mediaRecorder?.state === "recording") {
            mediaRecorder.stop();
          }
        }
      } else {
        onsetMs = Math.max(0, onsetMs - dt * 1.5);
        if (speechDetected) {
          if (!silenceStartedAt) silenceStartedAt = now;
          const cue = analyzeTranscriptTurnCompletion(interimSpeechText, { speechDurationMs: totalSpeechMs });
          if (now - silenceStartedAt >= cue.silenceHoldMs && totalSpeechMs >= 350) {
            if (mediaRecorder?.state === "recording") mediaRecorder.stop();
            return;
          }
          if (now - speechStartedAt >= 13000 && mediaRecorder?.state === "recording") {
            mediaRecorder.stop();
          }
        } else if (now - captureStartedAt > 13000 && mediaRecorder?.state === "recording") {
          window.vaniAvatar?.setAttentiveListening?.(false);
          mediaRecorder._markDiscard();
          mediaRecorder.stop();
          startUtteranceRecorder();
        } else if (!speechDetected) {
          window.vaniAvatar?.setAttentiveListening?.(false);
        }
      }
    };
    vadRafId = requestAnimationFrame(monitor);
  }

  function stopHandsFreeEngine() {
    handsFreeActive = false;
    micPausedByUser = false;
    voiceTurnSeq += 1;
    if (vadRafId) {
      cancelAnimationFrame(vadRafId);
      vadRafId = null;
    }
    stopWebSpeechRecognizer();
    if (activeVoiceAbort) {
      try { activeVoiceAbort.abort(); } catch {}
      activeVoiceAbort = null;
    }
    if (mediaRecorder && mediaRecorder.state === "recording") {
      try { mediaRecorder._markDiscard?.(); mediaRecorder.stop(); } catch {}
    }
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
    }
    micPopup.classList.add("hidden");
    btnHandsFree.classList.remove("mic-active-ring");
    setVaniStatus("Online");
  }

  btnHandsFree.addEventListener("click", async () => {
    if (handsFreeActive) return stopHandsFreeEngine();
    if (!navigator.mediaDevices?.getUserMedia) return;
    try {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      await ensureAudioUnlocked();
      const src = audioCtx.createMediaStreamSource(micStream);
      micAnalyser = audioCtx.createAnalyser();
      micAnalyser.fftSize = 512;
      micTimeData = new Uint8Array(micAnalyser.fftSize);
      micFreqData = new Uint8Array(micAnalyser.frequencyBinCount);
      src.connect(micAnalyser);
      handsFreeActive = true;
      micPausedByUser = false;
      calibratingUntil = performance.now() + 600;
      calibrationSamples = [];
      btnHandsFree.classList.add("mic-active-ring");
      micPopup.classList.remove("hidden");
      micPopupStatus.textContent = "Listening";
      micPopupSub.textContent = "Speak naturally; mid-thought pauses stay open";
      setVaniStatus("Listening");
      startWebSpeechRecognizer();
      startUtteranceRecorder();
    } catch {}
  });
  btnMicCancel.addEventListener("click", stopHandsFreeEngine);
  btnMicSendNow?.addEventListener("click", () => {
    if (handsFreeActive && mediaRecorder && mediaRecorder.state === "recording") {
      mediaRecorder._markForceSend?.();
      mediaRecorder.stop();
    }
  });
  btnMicPause.addEventListener("click", () => {
    micPausedByUser = !micPausedByUser;
    micPopupStatus.textContent = micPausedByUser ? "Microphone paused" : "Listening";
    if (!micPausedByUser && handsFreeActive) {
      startWebSpeechRecognizer();
      startUtteranceRecorder();
    } else {
      stopWebSpeechRecognizer();
    }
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

  const moodWaveCurtain = $("moodWaveCurtain");

  function setMoodVisualButton(modeObj) {
    if (!btnMood) return;
    const isPink = modeObj?.theme === "pink";
    const iconSvg = isPink ? SVG_ICONS.heart : SVG_ICONS.book;
    const labelTxt = String(modeObj?.label || (isPink ? "Life Partner" : "Study")).trim();
    btnMood.innerHTML = `${iconSvg}<span class="mood-btn-label" id="moodBtnLabel"></span>`;
    const lblEl = btnMood.querySelector(".mood-btn-label");
    if (lblEl) lblEl.textContent = labelTxt;
    btnMood.setAttribute("aria-label", `Switch Mode (${labelTxt})`);
  }

  function triggerMoodWave(targetThemeMood) {
    if (!moodWaveCurtain || !btnMood) return;
    const rect = btnMood.getBoundingClientRect();
    moodWaveCurtain.style.left = `${rect.left + rect.width / 2}px`;
    moodWaveCurtain.style.top = `${rect.top + rect.height / 2}px`;
    moodWaveCurtain.classList.remove("hidden", "is-active", "wave-to-partner", "wave-to-study");
    moodWaveCurtain.classList.add(targetThemeMood === "partner" ? "wave-to-partner" : "wave-to-study");
    void moodWaveCurtain.offsetWidth;
    moodWaveCurtain.classList.add("is-active");
    document.documentElement.setAttribute("data-morphing", "true");
    setTimeout(() => {
      moodWaveCurtain.classList.remove("is-active");
      moodWaveCurtain.classList.add("hidden");
      document.documentElement.removeAttribute("data-morphing");
    }, 4050);
  }

  function applyActiveModeState(index, { morph = false } = {}) {
    if (!customModes.length) {
      customModes = [{ id: "mode_1", label: "Study", theme: "blue", tone: "Clear, focused, encouraging" }];
    }
    activeModeIndex = ((index % customModes.length) + customModes.length) % customModes.length;
    const mode = getActiveMode();
    const nextMood = mode.theme === "pink" ? "partner" : "study";
    const themeChanged = nextMood !== currentMood;
    currentMood = nextMood;
    if (morph && themeChanged) triggerMoodWave(nextMood);
    document.documentElement.setAttribute("data-mood", currentMood);
    document.documentElement.setAttribute("data-theme", currentMood);
    window.vaniAvatar?.setExpression?.(currentMood === "partner" ? "warm" : "focused");
    setMoodVisualButton(mode);
    if (thinkingBar) {
      thinkingBar.dataset.indicator = currentMood === "partner" ? "heart" : "book";
    }
    renderChatForMode(mode.id);
  }

  btnMood.addEventListener("click", () => {
    if (isMoodMorphing || customModes.length === 0) return;
    isMoodMorphing = true;
    const nextIdx = customModes.length > 1 ? (activeModeIndex + 1) % customModes.length : 0;
    const prevTheme = currentMood;
    applyActiveModeState(nextIdx, { morph: true });
    const mode = getActiveMode();
    authFetch("/api/mood", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mood: currentMood, modeId: mode.id }),
    }).catch(() => {});
    setTimeout(() => { isMoodMorphing = false; }, prevTheme !== currentMood ? 650 : 250);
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
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && topMenuPopover && !topMenuPopover.classList.contains("hidden")) {
      setTopMenuOpen(false);
    }
  });

  // -------------------------------------------------------------------------
  // Theme 7 Agent Modal: Memories CRUD + Goals + Proactive Plans + Settings
  // -------------------------------------------------------------------------
  function switchConfigSubTab(sub = "persona") {
    cfgSubTabPersona?.classList.toggle("active", sub === "persona");
    cfgSubTabModes?.classList.toggle("active", sub === "modes");
    cfgSubTabApps?.classList.toggle("active", sub === "apps");
    cfgPanelPersona?.classList.toggle("hidden", sub !== "persona");
    cfgPanelModes?.classList.toggle("hidden", sub !== "modes");
    cfgPanelApps?.classList.toggle("hidden", sub !== "apps");
  }
  cfgSubTabPersona?.addEventListener("click", () => switchConfigSubTab("persona"));
  cfgSubTabModes?.addEventListener("click", () => switchConfigSubTab("modes"));
  cfgSubTabApps?.addEventListener("click", () => switchConfigSubTab("apps"));

  function switchAgentTab(tab, { subTab = null } = {}) {
    tabBtnMemories.classList.toggle("accent", tab === "memories");
    tabBtnGoals.classList.toggle("accent", tab === "goals");
    tabBtnProactive.classList.toggle("accent", tab === "proactive");
    tabBtnAgentSettings?.classList.toggle("accent", tab === "settings");
    tabBodyMemories.classList.toggle("hidden", tab !== "memories");
    tabBodyGoals.classList.toggle("hidden", tab !== "goals");
    tabBodyProactive.classList.toggle("hidden", tab !== "proactive");
    tabBodyAgentSettings?.classList.toggle("hidden", tab !== "settings");
    modalTabCaption.textContent =
      tab === "goals"
        ? "Goals & Adaptive Progress"
        : tab === "proactive"
          ? "Proactive Daily Plans"
          : tab === "settings"
            ? "Persona, Modes & Quick Apps"
            : "Memory Manager";
    if (tab === "memories") refreshMemories();
    if (tab === "goals") refreshGoals();
    if (tab === "proactive") refreshProactiveSuggestions();
    if (tab === "settings") {
      populateSettingsForm(userConfig);
      if (subTab) switchConfigSubTab(subTab);
    }
  }

  tabBtnMemories.addEventListener("click", () => switchAgentTab("memories"));
  tabBtnGoals.addEventListener("click", () => switchAgentTab("goals"));
  tabBtnProactive.addEventListener("click", () => switchAgentTab("proactive"));
  tabBtnAgentSettings?.addEventListener("click", () => switchAgentTab("settings"));
  btnOpenConfigSettings?.addEventListener("click", () => {
    setTopMenuOpen(false);
    settingsModal.classList.remove("hidden");
    switchAgentTab("settings", { subTab: "persona" });
  });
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
    renderQuickAppsGrid(userConfig?.quick_apps || []);
    quickAppsModal.classList.remove("hidden");
  });
  btnOpenAllQuickApps?.addEventListener("click", () => {
    openQuickAppsListInBrowser(userConfig?.quick_apps || []);
  });
  btnQuickAppsEdit?.addEventListener("click", () => {
    quickAppsModal.classList.add("hidden");
    settingsModal.classList.remove("hidden");
    switchAgentTab("settings", { subTab: "apps" });
  });
  document.querySelectorAll("[data-close]").forEach((b) => {
    b.addEventListener("click", () => $(b.dataset.close)?.classList.add("hidden"));
  });

  // Shared Safe Helpers for Quick Apps Grid, Mode Editor & Onboarding
  function sanitizeDraftWebUrl(rawUrl) {
    const trimmed = String(rawUrl || "").trim();
    if (!trimmed) throw new Error("Quick App URL cannot be empty.");
    const candidate = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : /^[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed)
        ? `https://${trimmed}`
        : trimmed;
    const parsed = new URL(candidate);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("URL must start with http:// or https://");
    }
    return parsed.toString();
  }

  function renderQuickAppsGrid(apps = []) {
    if (!quickAppsGrid) return;
    quickAppsGrid.innerHTML = "";
    const list = Array.isArray(apps) ? apps : [];
    if (!list.length) {
      const empty = document.createElement("div");
      empty.className = "memory-paragraph";
      empty.textContent = "No Quick Apps configured yet. Click Edit Apps to add your favorites.";
      quickAppsGrid.appendChild(empty);
      return;
    }
    list.forEach((app, idx) => {
      let safeHref = "";
      try { safeHref = sanitizeDraftWebUrl(app.url); } catch { return; }
      const link = document.createElement("a");
      link.className = `quick-app-pill${idx === 0 ? " accent" : ""}`;
      link.href = safeHref;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.innerHTML = `<svg class="quick-app-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="9"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>`;
      const nameSpan = document.createElement("span");
      nameSpan.className = "quick-app-name";
      nameSpan.textContent = app.name || "App";
      link.appendChild(nameSpan);
      quickAppsGrid.appendChild(link);
    });
  }

  function renderModesEditorList(containerEl, modesDraft, onUpdate) {
    if (!containerEl) return;
    containerEl.innerHTML = "";
    modesDraft.forEach((mode, idx) => {
      const row = document.createElement("div");
      row.className = "cfg-item-row";

      const grid = document.createElement("div");
      grid.className = "cfg-mode-grid";

      const labelInput = document.createElement("input");
      labelInput.type = "text";
      labelInput.className = "msg-input";
      labelInput.maxLength = 32;
      labelInput.value = mode.label || "";
      labelInput.placeholder = "Mode label (e.g., Work, Study)";
      labelInput.addEventListener("input", () => { mode.label = labelInput.value; });

      const themeSel = document.createElement("select");
      themeSel.className = "msg-input";
      [
        { value: "blue", text: "Blue Theme" },
        { value: "pink", text: "Pink Theme" },
      ].forEach((opt) => {
        const o = document.createElement("option");
        o.value = opt.value;
        o.textContent = opt.text;
        if ((mode.theme || "blue") === opt.value) o.selected = true;
        themeSel.appendChild(o);
      });
      themeSel.addEventListener("change", () => { mode.theme = themeSel.value; });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "auth-btn-secondary proactive-btn";
      delBtn.textContent = "Remove";
      delBtn.disabled = modesDraft.length <= 1;
      delBtn.addEventListener("click", () => {
        if (modesDraft.length <= 1) return;
        modesDraft.splice(idx, 1);
        onUpdate();
      });

      grid.appendChild(labelInput);
      grid.appendChild(themeSel);
      grid.appendChild(delBtn);

      const toneInput = document.createElement("input");
      toneInput.type = "text";
      toneInput.className = "msg-input";
      toneInput.maxLength = 240;
      toneInput.value = mode.tone || "";
      toneInput.placeholder = "Mode-specific tone & style...";
      toneInput.addEventListener("input", () => { mode.tone = toneInput.value; });

      row.appendChild(grid);
      row.appendChild(toneInput);
      containerEl.appendChild(row);
    });
  }

  function renderQuickAppsEditorList(containerEl, appsDraft, onUpdate) {
    if (!containerEl) return;
    containerEl.innerHTML = "";
    if (!appsDraft.length) {
      const empty = document.createElement("div");
      empty.className = "cfg-hint";
      empty.textContent = "No Quick Apps added yet. Use the inputs or preset chips above.";
      containerEl.appendChild(empty);
      return;
    }
    appsDraft.forEach((app, idx) => {
      const row = document.createElement("div");
      row.className = "cfg-item-row";
      const grid = document.createElement("div");
      grid.className = "cfg-app-row";
      grid.style.marginBottom = "0";

      const nameIn = document.createElement("input");
      nameIn.type = "text";
      nameIn.className = "msg-input";
      nameIn.maxLength = 40;
      nameIn.value = app.name || "";
      nameIn.placeholder = "App Name";
      nameIn.addEventListener("input", () => { app.name = nameIn.value; });

      const urlIn = document.createElement("input");
      urlIn.type = "text";
      urlIn.className = "msg-input";
      urlIn.value = app.url || "";
      urlIn.placeholder = "https://example.com";
      urlIn.addEventListener("input", () => { app.url = urlIn.value; });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "auth-btn-secondary proactive-btn";
      delBtn.textContent = "Remove";
      delBtn.addEventListener("click", () => {
        appsDraft.splice(idx, 1);
        onUpdate();
      });

      grid.appendChild(nameIn);
      grid.appendChild(urlIn);
      grid.appendChild(delBtn);
      row.appendChild(grid);
      containerEl.appendChild(row);
    });
  }

  function normalizeConfigPayloadFromDraft({ agentName, userNickname, tonePrompt, modesDraft, appsDraft }) {
    const cleanedModes = (modesDraft || []).map((m, idx) => ({
      id: String(m.id || `mode_${idx + 1}`).trim() || `mode_${idx + 1}`,
      label: String(m.label || "").trim() || `Mode ${idx + 1}`,
      theme: m.theme === "pink" ? "pink" : "blue",
      tone: String(m.tone || tonePrompt || "").trim() || "Warm, natural, supportive",
    }));
    if (!cleanedModes.length) throw new Error("Keep at least one mode.");

    const cleanedApps = (appsDraft || []).map((a, idx) => {
      const cleanName = String(a.name || "").trim();
      if (!cleanName) throw new Error(`Quick App #${idx + 1} needs a name.`);
      const cleanUrl = sanitizeDraftWebUrl(a.url || "");
      return {
        id: String(a.id || cleanName).toLowerCase().replace(/[^a-z0-9_-]/g, "") || `app_${idx + 1}`,
        name: cleanName,
        url: cleanUrl,
        category: String(a.category || "web").trim() || "web",
      };
    });

    return {
      agent_name: String(agentName || "").trim() || "VANI",
      user_nickname: String(userNickname || "").trim(),
      tone_prompt: String(tonePrompt || "").trim() || "Warm, natural, supportive, and concise",
      custom_modes: cleanedModes,
      quick_apps: cleanedApps,
    };
  }

  // -------------------------------------------------------------------------
  // Editable Settings Tab State & Save / Reset
  // -------------------------------------------------------------------------
  let cfgDraftModes = [];
  let cfgDraftApps = [];

  function populateSettingsForm(config) {
    const cfg = config || userConfig || {};
    if (cfgAgentName) cfgAgentName.value = cfg.agent_name || "VANI";
    if (cfgUserNickname) cfgUserNickname.value = cfg.user_nickname || "";
    if (cfgTonePrompt) cfgTonePrompt.value = cfg.tone_prompt || "Warm, natural, supportive, and concise";
    cfgDraftModes = JSON.parse(JSON.stringify(Array.isArray(cfg.custom_modes) && cfg.custom_modes.length ? cfg.custom_modes : customModes));
    cfgDraftApps = JSON.parse(JSON.stringify(Array.isArray(cfg.quick_apps) ? cfg.quick_apps : []));
    refreshCfgModesEditor();
    refreshCfgAppsEditor();
    if (cfgSaveFeedback) cfgSaveFeedback.textContent = "";
  }

  function refreshCfgModesEditor() {
    renderModesEditorList(cfgModesList, cfgDraftModes, refreshCfgModesEditor);
  }
  function refreshCfgAppsEditor() {
    renderQuickAppsEditorList(cfgQuickAppsList, cfgDraftApps, refreshCfgAppsEditor);
  }

  document.querySelectorAll("#cfgToneChips .cfg-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      if (cfgTonePrompt) cfgTonePrompt.value = chip.dataset.tone || "";
    });
  });

  btnCfgAddMode?.addEventListener("click", () => {
    if (cfgDraftModes.length >= 8) return;
    const nextNum = cfgDraftModes.length + 1;
    cfgDraftModes.push({
      id: `mode_${Date.now().toString(36)}_${nextNum}`,
      label: `Mode ${nextNum}`,
      theme: "blue",
      tone: cfgTonePrompt?.value.trim() || "Focused and helpful",
    });
    refreshCfgModesEditor();
  });

  btnCfgAddApp?.addEventListener("click", () => {
    const name = cfgNewAppName?.value.trim() || "";
    const rawUrl = cfgNewAppUrl?.value.trim() || "";
    if (!name || !rawUrl) {
      if (cfgSaveFeedback) cfgSaveFeedback.textContent = "Enter both app name and URL.";
      return;
    }
    try {
      const url = sanitizeDraftWebUrl(rawUrl);
      cfgDraftApps.push({ id: `app_${Date.now().toString(36)}`, name, url, category: "web" });
      if (cfgNewAppName) cfgNewAppName.value = "";
      if (cfgNewAppUrl) cfgNewAppUrl.value = "";
      if (cfgSaveFeedback) cfgSaveFeedback.textContent = "";
      refreshCfgAppsEditor();
    } catch (err) {
      if (cfgSaveFeedback) cfgSaveFeedback.textContent = err.message;
    }
  });

  btnCfgSave?.addEventListener("click", async () => {
    try {
      const payload = normalizeConfigPayloadFromDraft({
        agentName: cfgAgentName?.value,
        userNickname: cfgUserNickname?.value,
        tonePrompt: cfgTonePrompt?.value,
        modesDraft: cfgDraftModes,
        appsDraft: cfgDraftApps,
      });
      const res = await authFetch("/api/user/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (cfgSaveFeedback) cfgSaveFeedback.textContent = data.error || "Could not save settings.";
        return;
      }
      applyUserConfigToWorkspace(data.config);
      populateSettingsForm(data.config);
      if (cfgSaveFeedback) cfgSaveFeedback.textContent = "Saved! Your personalized settings are live.";
    } catch (err) {
      if (cfgSaveFeedback) cfgSaveFeedback.textContent = err.message;
    }
  });

  function getCustomAvatarStorageKey(user = currentUser) {
    return user?.id ? `vani_custom_avatar_${user.id}` : "";
  }

  function applyCustomAvatarForUser(user = currentUser) {
    const key = getCustomAvatarStorageKey(user);
    let saved = "";
    if (key) {
      try { saved = localStorage.getItem(key) || ""; } catch {}
    }
    const targetSrc = saved || "./assets/vani-avatar.png?v=20261218";
    window.vaniAvatar?.setAvatarSrc?.(saved || "");
    if (cfgAvatarPreview) cfgAvatarPreview.src = targetSrc;
  }

  btnCfgAvatarUpload?.addEventListener("click", () => {
    if (cfgAvatarFileInput) {
      cfgAvatarFileInput.value = "";
      cfgAvatarFileInput.click();
    }
  });

  cfgAvatarFileInput?.addEventListener("change", () => {
    const file = cfgAvatarFileInput.files?.[0];
    if (!file || !file.type.startsWith("image/") || file.size > 5 * 1024 * 1024) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || "");
      if (!dataUrl.startsWith("data:image/")) return;
      const key = getCustomAvatarStorageKey();
      if (key) {
        try { localStorage.setItem(key, dataUrl); } catch {}
      }
      window.vaniAvatar?.setAvatarSrc?.(dataUrl);
      if (cfgAvatarPreview) cfgAvatarPreview.src = dataUrl;
      if (cfgSaveFeedback) cfgSaveFeedback.textContent = "Custom avatar updated cleanly!";
    };
    reader.readAsDataURL(file);
  });

  btnCfgAvatarReset?.addEventListener("click", () => {
    const key = getCustomAvatarStorageKey();
    if (key) {
      try { localStorage.removeItem(key); } catch {}
    }
    window.vaniAvatar?.setAvatarSrc?.("");
    if (cfgAvatarPreview) cfgAvatarPreview.src = "./assets/vani-avatar.png?v=20261218";
    if (cfgSaveFeedback) cfgSaveFeedback.textContent = "Restored default Vani portrait.";
  });

  btnCfgReset?.addEventListener("click", async () => {
    const res = await authFetch("/api/user/config/reset", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.config) {
      applyUserConfigToWorkspace(data.config);
      populateSettingsForm(data.config);
      if (cfgSaveFeedback) cfgSaveFeedback.textContent = "Reset to default workspace settings.";
    }
  });

  // -------------------------------------------------------------------------
  // First-Time Per-User Onboarding Wizard (3 Steps)
  // -------------------------------------------------------------------------
  let onbCurrentStep = 1;
  let onbDraftModes = [];
  let onbDraftApps = [];

  function showOnboardingError(msg = "") {
    if (!onbErrorMsg) return;
    if (msg) {
      onbErrorMsg.textContent = msg;
      onbErrorMsg.classList.remove("hidden");
    } else {
      onbErrorMsg.classList.add("hidden");
    }
  }

  function refreshOnbModesEditor() {
    renderModesEditorList(onbModesList, onbDraftModes, refreshOnbModesEditor);
  }
  function refreshOnbAppsEditor() {
    renderQuickAppsEditorList(onbQuickAppsList, onbDraftApps, refreshOnbAppsEditor);
  }

  function setOnboardingStep(step) {
    onbCurrentStep = Math.max(1, Math.min(3, step));
    onbStep1?.classList.toggle("hidden", onbCurrentStep !== 1);
    onbStep2?.classList.toggle("hidden", onbCurrentStep !== 2);
    onbStep3?.classList.toggle("hidden", onbCurrentStep !== 3);
    btnOnbBack?.classList.toggle("hidden", onbCurrentStep === 1);
    btnOnbNext?.classList.toggle("hidden", onbCurrentStep === 3);
    btnOnbFinish?.classList.toggle("hidden", onbCurrentStep !== 3);
    const captions = {
      1: "Step 1 of 3 — Agent Identity & Tone",
      2: "Step 2 of 3 — Rename & Customize Modes",
      3: "Step 3 of 3 — Quick Apps Setup",
    };
    if (onbStepIndicator) onbStepIndicator.textContent = captions[onbCurrentStep];
    if (onbProgressFill) onbProgressFill.style.width = `${onbCurrentStep === 1 ? 33 : onbCurrentStep === 2 ? 66 : 100}%`;
    showOnboardingError("");
  }

  function openOnboardingWizard(config, user) {
    const cfg = config || {};
    if (onbAgentName) onbAgentName.value = cfg.agent_name || "VANI";
    if (onbUserNickname) onbUserNickname.value = cfg.user_nickname || user?.name || "";
    if (onbTonePrompt) onbTonePrompt.value = cfg.tone_prompt || "Warm, natural, supportive, and concise";
    onbDraftModes = JSON.parse(JSON.stringify(Array.isArray(cfg.custom_modes) && cfg.custom_modes.length ? cfg.custom_modes : customModes));
    onbDraftApps = JSON.parse(JSON.stringify(Array.isArray(cfg.quick_apps) ? cfg.quick_apps : []));
    refreshOnbModesEditor();
    refreshOnbAppsEditor();
    setOnboardingStep(1);
    onboardingModal?.classList.remove("hidden");
  }

  document.querySelectorAll("#onbToneChips .cfg-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      if (onbTonePrompt) onbTonePrompt.value = chip.dataset.tone || "";
    });
  });

  document.querySelectorAll("#onbModePresetChips .cfg-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      if (onbDraftModes.length >= 8) return;
      const lbl = chip.dataset.modeLabel || "Work";
      if (onbDraftModes.some((m) => m.label.toLowerCase() === lbl.toLowerCase())) return;
      onbDraftModes.push({
        id: `mode_${Date.now().toString(36)}_${onbDraftModes.length + 1}`,
        label: lbl,
        theme: chip.dataset.modeTheme === "pink" ? "pink" : "blue",
        tone: chip.dataset.modeTone || "Focused and encouraging",
      });
      refreshOnbModesEditor();
    });
  });

  btnOnbAddMode?.addEventListener("click", () => {
    if (onbDraftModes.length >= 8) return;
    const nextNum = onbDraftModes.length + 1;
    onbDraftModes.push({
      id: `mode_${Date.now().toString(36)}_${nextNum}`,
      label: `Mode ${nextNum}`,
      theme: "blue",
      tone: onbTonePrompt?.value.trim() || "Focused and encouraging",
    });
    refreshOnbModesEditor();
  });

  document.querySelectorAll("#onbAppPresetChips .cfg-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const name = chip.dataset.appName || "";
      const url = chip.dataset.appUrl || "";
      if (!name || !url) return;
      if (onbDraftApps.some((a) => a.url === url)) return;
      onbDraftApps.push({ id: `app_${Date.now().toString(36)}`, name, url, category: "web" });
      refreshOnbAppsEditor();
    });
  });

  btnOnbAddApp?.addEventListener("click", () => {
    const name = onbNewAppName?.value.trim() || "";
    const rawUrl = onbNewAppUrl?.value.trim() || "";
    if (!name || !rawUrl) {
      showOnboardingError("Enter both Quick App name and URL.");
      return;
    }
    try {
      const url = sanitizeDraftWebUrl(rawUrl);
      onbDraftApps.push({ id: `app_${Date.now().toString(36)}`, name, url, category: "web" });
      if (onbNewAppName) onbNewAppName.value = "";
      if (onbNewAppUrl) onbNewAppUrl.value = "";
      showOnboardingError("");
      refreshOnbAppsEditor();
    } catch (err) {
      showOnboardingError(err.message);
    }
  });

  btnOnbBack?.addEventListener("click", () => setOnboardingStep(onbCurrentStep - 1));
  btnOnbNext?.addEventListener("click", () => {
    if (onbCurrentStep === 2 && onbDraftModes.length === 0) {
      showOnboardingError("Add at least one mode before continuing.");
      return;
    }
    setOnboardingStep(onbCurrentStep + 1);
  });

  btnOnbFinish?.addEventListener("click", async () => {
    try {
      const payload = normalizeConfigPayloadFromDraft({
        agentName: onbAgentName?.value,
        userNickname: onbUserNickname?.value,
        tonePrompt: onbTonePrompt?.value,
        modesDraft: onbDraftModes,
        appsDraft: onbDraftApps,
      });
      const res = await authFetch("/api/user/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        showOnboardingError(data.error || "Could not save onboarding preferences.");
        return;
      }
      onboardingModal?.classList.add("hidden");
      applyUserConfigToWorkspace(data.config);
      refreshProactiveSuggestions();
      loadHistoryForModes();
    } catch (err) {
      showOnboardingError(err.message);
    }
  });

  function applyUserConfigToWorkspace(config) {
    if (!config) return;
    const prevModeId = getActiveMode().id;
    userConfig = config;
    customModes = Array.isArray(config.custom_modes) && config.custom_modes.length
      ? config.custom_modes
      : customModes;
    const preservedIdx = customModes.findIndex((m) => m.id === prevModeId);
    activeModeIndex = preservedIdx >= 0 ? preservedIdx : 0;

    const agentName = getAgentName();
    const nick = String(config.user_nickname || "").trim();
    document.title = `${agentName} — Personal Assistant Agent`;
    setVaniStatus(thinkingCount > 0 ? "Thinking..." : (handsFreeActive ? "Listening" : "Online"));
    if (thinkingTextEl) thinkingTextEl.textContent = `${agentName} is thinking...`;
    if (entryMsg) {
      entryMsg.placeholder = nick ? `I am waiting for you, ${nick}.` : "I am waiting for you.";
    }
    if (!isVoicePlaybackActive) renderCaptions([], 0);
    renderQuickAppsGrid(config.quick_apps || []);
    applyActiveModeState(activeModeIndex, { morph: false });
  }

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
      editBtn.className = "auth-btn-secondary proactive-btn";
      editBtn.textContent = editingMemoryId === mem.id ? "Cancel" : "Edit";
      editBtn.onclick = () => {
        editingMemoryId = editingMemoryId === mem.id ? null : mem.id;
        renderMemoriesList();
      };

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "auth-btn-secondary proactive-btn";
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
        saveEditBtn.className = "auth-btn-primary proactive-btn";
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
      delBtn.className = "auth-btn-secondary proactive-btn";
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
      logBtn.className = "auth-btn-primary proactive-btn";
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
          acc.className = "auth-btn-primary proactive-btn";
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
          dis.className = "auth-btn-secondary proactive-btn";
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
  // Gemini-Style Auth Gate (Sign Up First, Sign In, Google OAuth, Forgot Password)
  // -------------------------------------------------------------------------
  let isRegisterAuthMode = true;
  let configuredGoogleClientId = "";

  function showAuthError(msg = "") {
    if (msg) loginSuccessMsg?.classList.add("hidden");
    if (!loginErrorMsg) return;
    if (msg) {
      loginErrorMsg.textContent = msg;
      loginErrorMsg.classList.remove("hidden");
    } else {
      loginErrorMsg.textContent = "";
      loginErrorMsg.classList.add("hidden");
    }
  }

  function showAuthSuccess(msg = "") {
    if (msg) loginErrorMsg?.classList.add("hidden");
    if (!loginSuccessMsg) return;
    if (msg) {
      loginSuccessMsg.textContent = msg;
      loginSuccessMsg.classList.remove("hidden");
    } else {
      loginSuccessMsg.textContent = "";
      loginSuccessMsg.classList.add("hidden");
    }
  }

  function updatePasswordStrength(pwd = "") {
    if (!authStrengthFill || !authStrengthText) return;
    const val = String(pwd || "");
    if (!val) {
      authStrengthFill.style.width = "0%";
      authStrengthFill.style.background = "#EF4444";
      authStrengthText.textContent = "At least 6 characters";
      return;
    }
    let classes = 0;
    if (/[a-z]/.test(val)) classes += 1;
    if (/[A-Z]/.test(val)) classes += 1;
    if (/\d/.test(val)) classes += 1;
    if (/[^A-Za-z0-9]/.test(val)) classes += 1;

    if (val.length < 6) {
      authStrengthFill.style.width = "25%";
      authStrengthFill.style.background = "#EF4444";
      authStrengthText.textContent = "Too short (min 6 chars)";
    } else if (val.length < 8 || classes < 2) {
      authStrengthFill.style.width = "55%";
      authStrengthFill.style.background = "#F59E0B";
      authStrengthText.textContent = "Fair (8+ mixed chars stronger)";
    } else if (val.length >= 10 && classes >= 3) {
      authStrengthFill.style.width = "100%";
      authStrengthFill.style.background = "#10B981";
      authStrengthText.textContent = "Strong password";
    } else {
      authStrengthFill.style.width = "78%";
      authStrengthFill.style.background = "#3B82F6";
      authStrengthText.textContent = "Good password";
    }
  }

  function setButtonLoading(btnEl, spinnerEl, loading) {
    if (btnEl) btnEl.disabled = Boolean(loading);
    if (spinnerEl) spinnerEl.classList.toggle("hidden", !loading);
  }

  function showMainAuthView() {
    authMainView?.classList.remove("hidden");
    forgotPasswordView?.classList.add("hidden");
    if (loginTitle) loginTitle.textContent = "Welcome to Vani";
    if (loginSubtitle) {
      loginSubtitle.textContent = "Your personal AI that remembers your goals, tone, and progress.";
    }
  }

  function showForgotPasswordView(prefillEmail = "") {
    authMainView?.classList.add("hidden");
    forgotPasswordView?.classList.remove("hidden");
    forgotStepRequest?.classList.remove("hidden");
    forgotStepVerify?.classList.add("hidden");
    showAuthError("");
    showAuthSuccess("");
    if (loginTitle) loginTitle.textContent = "Reset your password";
    if (loginSubtitle) {
      loginSubtitle.textContent = "Enter your email to receive a 6-digit verification code.";
    }
    if (forgotEmailInput && prefillEmail) forgotEmailInput.value = prefillEmail;
    if (resetOtpInput) resetOtpInput.value = "";
    if (resetNewPassInput) resetNewPassInput.value = "";
    if (resetConfirmPassInput) resetConfirmPassInput.value = "";
    forgotEmailInput?.focus();
  }

  function setAuthMode(registerMode, { keepFeedback = false } = {}) {
    isRegisterAuthMode = Boolean(registerMode);
    showMainAuthView();
    authTabLogin?.classList.toggle("active", !isRegisterAuthMode);
    authTabRegister?.classList.toggle("active", isRegisterAuthMode);
    authTabLogin?.setAttribute("aria-selected", String(!isRegisterAuthMode));
    authTabRegister?.setAttribute("aria-selected", String(isRegisterAuthMode));
    authNameWrap?.classList.toggle("hidden", !isRegisterAuthMode);
    authPasswordStrengthWrap?.classList.toggle("hidden", !isRegisterAuthMode);
    authPasswordConfirmWrap?.classList.toggle("hidden", !isRegisterAuthMode);
    authForgotRow?.classList.toggle("hidden", isRegisterAuthMode);

    if (authSubmitLabel) {
      authSubmitLabel.textContent = isRegisterAuthMode ? "Create Account" : "Sign In";
    } else if (btnAuthSubmit) {
      btnAuthSubmit.textContent = isRegisterAuthMode ? "Create Account" : "Sign In";
    }
    if (btnAuthSwitchHint) {
      btnAuthSwitchHint.textContent = isRegisterAuthMode
        ? "Already have an account? Sign In"
        : "New to Vani? Create Account";
    }
    if (authPasswordInput) {
      authPasswordInput.setAttribute("autocomplete", isRegisterAuthMode ? "new-password" : "current-password");
      authPasswordInput.placeholder = isRegisterAuthMode
        ? "Create password (min 6 characters)"
        : "Password";
    }
    if (!isRegisterAuthMode && authPasswordConfirmInput) authPasswordConfirmInput.value = "";
    if (!keepFeedback) {
      showAuthError("");
      showAuthSuccess("");
    }
  }
  setAuthMode(true);

  authTabLogin?.addEventListener("click", () => setAuthMode(false));
  authTabRegister?.addEventListener("click", () => setAuthMode(true));
  btnAuthSwitchHint?.addEventListener("click", () => setAuthMode(!isRegisterAuthMode));

  [authNameInput, authEmailInput, authPasswordInput, authPasswordConfirmInput, forgotEmailInput, resetOtpInput, resetNewPassInput, resetConfirmPassInput]
    .filter(Boolean)
    .forEach((inp) => {
      inp.addEventListener("input", () => {
        showAuthError("");
        if (inp === authPasswordInput) updatePasswordStrength(authPasswordInput.value);
      });
    });

  btnAuthPassToggle?.addEventListener("click", () => {
    if (!authPasswordInput) return;
    const isHidden = authPasswordInput.type === "password";
    authPasswordInput.type = isHidden ? "text" : "password";
    if (authPasswordConfirmInput) authPasswordConfirmInput.type = isHidden ? "text" : "password";
    btnAuthPassToggle.setAttribute("aria-label", isHidden ? "Hide password" : "Show password");
  });

  btnResetPassToggle?.addEventListener("click", () => {
    if (!resetNewPassInput) return;
    const isHidden = resetNewPassInput.type === "password";
    resetNewPassInput.type = isHidden ? "text" : "password";
    if (resetConfirmPassInput) resetConfirmPassInput.type = isHidden ? "text" : "password";
    btnResetPassToggle.setAttribute("aria-label", isHidden ? "Hide new password" : "Show new password");
  });

  btnAuthForgot?.addEventListener("click", () => {
    showForgotPasswordView(String(authEmailInput?.value || "").trim());
  });
  btnBackToAuth?.addEventListener("click", () => setAuthMode(false));
  btnAlreadyHaveCode?.addEventListener("click", () => {
    forgotStepVerify?.classList.remove("hidden");
    if (loginSubtitle) {
      loginSubtitle.textContent = "Enter your email, 6-digit verification code, and new password.";
    }
    resetOtpInput?.focus();
  });

  btnGoogleContinue?.addEventListener("click", () => {
    showAuthError("");
    if (configuredGoogleClientId && window.google?.accounts?.id) {
      try {
        window.google.accounts.id.prompt();
        return;
      } catch {}
    }
    showAuthError(
      configuredGoogleClientId
        ? "Google Sign-In script is loading or blocked by an ad-blocker. Please allow accounts.google.com or use Email & Password below."
        : "Google Sign-In Client ID is not configured yet on this backend (set GOOGLE_CLIENT_ID). Please sign up or sign in with Email & Password below."
    );
  });

  btnSendResetOtp?.addEventListener("click", async () => {
    const email = String(forgotEmailInput?.value || "").trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showAuthError("Please enter a valid email address.");
      return;
    }
    setButtonLoading(btnSendResetOtp, forgotSendSpinner, true);
    try {
      const res = await authFetch("/api/auth/forgot-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        showAuthError(data.error || "Could not send verification code.");
        return;
      }
      forgotStepVerify?.classList.remove("hidden");
      showAuthSuccess(data.message || "If an account exists for that email, a 6-digit code was sent.");
      resetOtpInput?.focus();
    } catch (err) {
      showAuthError(`Could not reach Vani backend: ${err.message}`);
    } finally {
      setButtonLoading(btnSendResetOtp, forgotSendSpinner, false);
    }
  });

  btnConfirmResetPass?.addEventListener("click", async () => {
    const email = String(forgotEmailInput?.value || "").trim().toLowerCase();
    const code = String(resetOtpInput?.value || "").trim();
    const newPassword = String(resetNewPassInput?.value || "");
    const confirmPassword = String(resetConfirmPassInput?.value || "");
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showAuthError("Please enter a valid email address.");
      return;
    }
    if (!/^\d{6}$/.test(code)) {
      showAuthError("Please enter the 6-digit verification code.");
      return;
    }
    if (newPassword.length < 6) {
      showAuthError("New password must be at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      showAuthError("New passwords do not match.");
      return;
    }
    setButtonLoading(btnConfirmResetPass, forgotResetSpinner, true);
    try {
      const res = await authFetch("/api/auth/reset-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, code, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        showAuthError(data.error || "Could not reset password.");
        return;
      }
      if (authEmailInput) authEmailInput.value = email;
      setAuthMode(false, { keepFeedback: true });
      showAuthSuccess(data.message || "Password updated! Please sign in with your new password.");
    } catch (err) {
      showAuthError(`Could not reach Vani backend: ${err.message}`);
    } finally {
      setButtonLoading(btnConfirmResetPass, forgotResetSpinner, false);
    }
  });

  emailAuthForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = String(authEmailInput?.value || "").trim().toLowerCase();
    const password = String(authPasswordInput?.value || "");
    const confirmPassword = String(authPasswordConfirmInput?.value || "");
    const name = String(authNameInput?.value || "").trim();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      showAuthError("Please enter a valid email address.");
      return;
    }
    if (!password) {
      showAuthError("Please enter your password.");
      return;
    }
    if (isRegisterAuthMode && password.length < 6) {
      showAuthError("Password must be at least 6 characters.");
      return;
    }
    if (isRegisterAuthMode && password !== confirmPassword) {
      showAuthError("Passwords do not match. Please confirm your password.");
      return;
    }
    const route = isRegisterAuthMode ? "/api/auth/signup" : "/api/auth/login";
    setButtonLoading(btnAuthSubmit, authSubmitSpinner, true);
    try {
      const res = await authFetch(route, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(isRegisterAuthMode ? { email, password, name } : { email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        showAuthError(data.error || "Authentication failed.");
        return;
      }
      if (data.token) sessionBearerToken = data.token;
      if (authPasswordInput) authPasswordInput.value = "";
      if (authPasswordConfirmInput) authPasswordConfirmInput.value = "";
      updatePasswordStrength("");
      await applyAuthenticatedUser(data.user, data.onboarding_completed);
    } catch (err) {
      showAuthError(`Could not reach Vani backend: ${err.message}`);
    } finally {
      setButtonLoading(btnAuthSubmit, authSubmitSpinner, false);
    }
  });

  function showGoogleLogin(msg = "", { isSuccess = false, defaultToSignUp = true } = {}) {
    isSessionReady = false;
    setAuthMode(defaultToSignUp, { keepFeedback: false });
    googleLoginOverlay.classList.remove("hidden");
    if (authPasswordInput) authPasswordInput.value = "";
    if (authPasswordConfirmInput) authPasswordConfirmInput.value = "";
    updatePasswordStrength("");
    if (isSuccess) {
      showAuthSuccess(msg);
    } else {
      showAuthError(msg);
    }
  }

  async function applyAuthenticatedUser(user, onboardingCompletedHint = undefined) {
    currentUser = user;
    isSessionReady = true;
    modeChats = {};
    cachedMemories = [];
    userConfig = null;
    activeProactiveSuggestion = null;
    proactiveBanner?.classList.add("hidden");
    settingsModal?.classList.add("hidden");
    quickAppsModal?.classList.add("hidden");
    onboardingModal?.classList.add("hidden");
    googleLoginOverlay.classList.add("hidden");
    showAuthError("");
    showAuthSuccess("");
    applyCustomAvatarForUser(user);
    window.vaniAvatar?.setExpression?.(currentMood === "partner" ? "warm" : "focused");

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

    try {
      const cfgRes = await authFetch("/api/user/config");
      if (cfgRes.ok) {
        const cfgData = await cfgRes.json();
        if (cfgData?.config) {
          applyUserConfigToWorkspace(cfgData.config);
          if (!cfgData.config.onboarding_completed) {
            openOnboardingWizard(cfgData.config, user);
            return;
          }
        }
      }
    } catch {}

    renderChatForMode(getActiveMode().id);
    refreshProactiveSuggestions();
    loadHistoryForModes();
  }

  async function loadHistoryForModes() {
    for (const m of customModes) {
      try {
        const res = await authFetch(`/api/history?modeId=${encodeURIComponent(m.id)}`);
        if (!res.ok) continue;
        const data = await res.json();
        if (Array.isArray(data.items) && data.items.length > 0) {
          modeChats[m.id] = data.items.map((c) => ({
            sender: c.role === "assistant" ? getAgentName() : getUserDisplayName(),
            message: c.content,
            isVani: c.role === "assistant",
          }));
        }
      } catch {}
    }
    renderChatForMode(getActiveMode().id);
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
    configuredGoogleClientId = clientId;
    authGoogleDivider?.classList.remove("hidden");
    if (!clientId) {
      googleSignInBtnWrap?.classList.add("hidden");
      btnGoogleContinue?.classList.remove("hidden");
      return;
    }
    let gsiChecks = 0;
    const waitGsi = () => {
      if (window.google?.accounts?.id) {
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: handleGoogleCredentialResponse,
        });
        if (googleSignInBtnWrap) {
          googleSignInBtnWrap.innerHTML = "";
          window.google.accounts.id.renderButton(googleSignInBtnWrap, {
            theme: "outline",
            size: "large",
            shape: "pill",
            text: "continue_with",
          });
          googleSignInBtnWrap.classList.remove("hidden");
          btnGoogleContinue?.classList.add("hidden");
        }
      } else if (gsiChecks < 25) {
        gsiChecks += 1;
        setTimeout(waitGsi, 200);
      } else {
        googleSignInBtnWrap?.classList.add("hidden");
        btnGoogleContinue?.classList.remove("hidden");
      }
    };
    waitGsi();
  }

  btnHeaderLogout.addEventListener("click", async () => {
    setTopMenuOpen(false);
    stopAllResponseActivity();
    sessionBearerToken = "";
    currentUser = null;
    userConfig = null;
    modeChats = {};
    cachedMemories = [];
    onboardingModal?.classList.add("hidden");
    settingsModal?.classList.add("hidden");
    quickAppsModal?.classList.add("hidden");
    await authFetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    showGoogleLogin("Signed out cleanly.", { isSuccess: true, defaultToSignUp: false });
  });

  // Telemetry, Warmup + Rolling 3-Ping RTT (10s), Real Sync Status, Voice & Battery Pills
  const pingSamples = [];
  let pingWarmedUp = false;

  function applyPingUi(avgMs, online = true) {
    if (!pillPing) return;
    pillPing.classList.remove("ping-good", "ping-mid", "ping-bad");
    if (!online || avgMs === null || !Number.isFinite(avgMs)) {
      pillPing.textContent = "Offline";
      pillPing.classList.add("ping-bad");
      return;
    }
    const ms = Math.max(1, Math.round(avgMs));
    pillPing.textContent = `${ms} ms`;
    if (ms < 150) pillPing.classList.add("ping-good");
    else if (ms < 400) pillPing.classList.add("ping-mid");
    else pillPing.classList.add("ping-bad");
  }

  async function warmupPingOnce() {
    if (pingWarmedUp) return;
    pingWarmedUp = true;
    try {
      await fetch(apiUrl("/api/ping"), { cache: "no-store", credentials: "include" });
    } catch {}
  }

  async function measureLivePing() {
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      applyPingUi(null, false);
      renderSyncPill("offline");
      return null;
    }
    await warmupPingOnce();
    const t0 = performance.now();
    try {
      const res = await fetch(apiUrl("/api/ping"), { cache: "no-store", credentials: "include" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rtt = Math.max(1, Math.round(performance.now() - t0));
      pingSamples.push(rtt);
      if (pingSamples.length > 3) pingSamples.shift();
      const avg = Math.round(pingSamples.reduce((a, b) => a + b, 0) / pingSamples.length);
      applyPingUi(avg, true);
      if (syncInFlightCount === 0 && lastSyncOk) renderSyncPill("synced");
      return avg;
    } catch {
      applyPingUi(null, false);
      renderSyncPill("offline");
      return null;
    }
  }

  async function checkBackendHealthAndRetry() {
    renderSyncPill("syncing");
    try {
      const res = await authFetch("/api/health");
      const data = await res.json().catch(() => ({}));
      lastSyncOk = Boolean(res.ok && data?.ok);
      renderSyncPill(lastSyncOk ? "synced" : "offline");
      if (lastSyncOk && isSessionReady) {
        refreshMemories().catch(() => {});
      }
      return lastSyncOk;
    } catch {
      lastSyncOk = false;
      renderSyncPill("offline");
      return false;
    }
  }

  pillCloud?.addEventListener("click", () => {
    checkBackendHealthAndRetry();
  });
  window.addEventListener("online", () => {
    measureLivePing();
    checkBackendHealthAndRetry();
  });
  window.addEventListener("offline", () => {
    applyPingUi(null, false);
    renderSyncPill("offline");
  });

  function applyBatteryState(batObj = null) {
    if (!pillBattery) return;
    if (!batObj || typeof batObj.level !== "number" || !Number.isFinite(batObj.level)) {
      pillBattery.textContent = "AC";
      pillBattery.title = "Power: AC / Wall";
      return;
    }
    const pct = Math.max(0, Math.min(100, Math.round(batObj.level * 100)));
    if (batObj.charging) {
      pillBattery.textContent = pct >= 99 ? "AC" : `⚡ ${pct}%`;
      pillBattery.title = `Charging (${pct}%)`;
    } else {
      pillBattery.textContent = `${pct}%`;
      pillBattery.title = `On Battery (${pct}%)`;
    }
  }

  if (navigator.getBattery) {
    navigator.getBattery().then((b) => {
      const upd = () => applyBatteryState(b);
      upd();
      b.addEventListener("levelchange", upd);
      b.addEventListener("chargingchange", upd);
    }).catch(() => applyBatteryState(null));
  } else {
    applyBatteryState(null);
  }

  window.VaniWebDebug = {
    getState: () => ({
      isSessionReady,
      currentUser,
      currentMood,
      activeMode: getActiveMode(),
      userConfig,
      onboardingOpen: Boolean(onboardingModal && !onboardingModal.classList.contains("hidden")),
      isMuted,
      handsFreeActive,
      pingSamples: [...pingSamples],
    }),
    getPillStates: () => ({
      pingText: pillPing?.textContent || "",
      pingClass: pillPing?.className || "",
      voiceText: pillVoice?.textContent || "",
      syncText: pillCloud?.textContent || "",
      batteryText: pillBattery?.textContent || "",
      moodText: btnMood?.textContent?.trim() || "",
    }),
    measureLivePing,
    updateVoicePill,
    toggleVoiceOutput,
    playVoiceReply,
    speakWithBrowserTts,
    cleanTextForBrowserSpeech,
    setSyncState(state) {
      if (state === "offline") lastSyncOk = false;
      if (state === "synced") lastSyncOk = true;
      renderSyncPill(state);
    },
    applyBatteryState,
    analyzeTranscriptTurnCompletion,
    executeBrowserActions,
    handleWebStudyTimer,
    scrollChatToBottom,
    applySessionTokenForTest(token, user) {
      sessionBearerToken = token;
      return applyAuthenticatedUser(user);
    },
  };

  async function boot() {
    updateVoicePill();
    await warmupPingOnce();
    measureLivePing();
    setInterval(measureLivePing, 10000);
    await initGoogleButton();
    try {
      const meRes = await apiFetch("/api/auth/me");
      if (meRes.ok) {
        const data = await meRes.json();
        if (data?.user) {
          await applyAuthenticatedUser(data.user, data.onboarding_completed);
          return;
        }
      }
    } catch {}
    if (!isSessionReady) showGoogleLogin("", { defaultToSignUp: true });
  }

  boot();
})();
