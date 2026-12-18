(() => {
  const $ = (id) => document.getElementById(id);

  const IS_LOCAL_HOST = ["127.0.0.1", "localhost", ""].includes(window.location.hostname);
  const API_BASE = IS_LOCAL_HOST
    ? ""
    : String(window.VANI_API_BASE_URL || "https://vani-54g3.onrender.com").trim().replace(/\/+$/, "");

  function apiUrl(url) {
    if (/^https?:\/\//i.test(url)) return url;
    return API_BASE ? `${API_BASE}${url.startsWith("/") ? url : `/${url}`}` : url;
  }

  let authSessionToken = "";
  let memorySessionToken = "";
  let isSessionUnlocked = false;
  let pollTimerStarted = false;
  let hasInitialGreeting = false;
  let latestAuthStatus = {
    configured: false,
    hasSecurityQuestion: false,
    securityQuestion: "",
  };

  const ALLOWED_UPLOAD_EXTS = new Set([
    ".txt", ".md", ".js", ".py", ".html", ".css", ".json", ".pdf", ".png", ".jpg", ".jpeg", ".webp",
  ]);
  const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

  function escapeHTML(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }
  window.VaniSanitize = { escapeHTML };

  let syncInFlightCount = 0;
  let lastSyncOk = true;
  let lastCloudConnected = true;

  function isTrackedPersistenceRoute(url = "") {
    const clean = String(url || "").split("?")[0];
    return /^\/api\/(chat|voice-chat|mood|voice-toggle|memories|history)\b/.test(clean);
  }

  function renderSyncPill(overrideState = null) {
    const pill = document.getElementById("pillCloud");
    if (!pill) return;
    let state = overrideState;
    if (!state) {
      if (typeof navigator !== "undefined" && navigator.onLine === false) state = "offline";
      else if (syncInFlightCount > 0) state = "syncing";
      else if (!lastSyncOk) state = "offline";
      else state = lastCloudConnected ? "synced" : "local";
    }
    pill.classList.remove("pill-syncing", "pill-offline");
    if (state === "syncing") {
      pill.textContent = "Syncing...";
      pill.classList.add("pill-syncing");
      pill.title = "Saving changes...";
    } else if (state === "offline" || state === "retry") {
      pill.textContent = "Offline";
      pill.classList.add("pill-offline");
      pill.title = "Sync unreachable — click to retry";
    } else if (state === "local") {
      pill.textContent = "Local";
      pill.title = "Saved locally";
    } else {
      pill.textContent = "Synced";
      pill.title = "Cloud persistence synced (200 OK)";
    }
  }

  async function authFetch(url, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    if (authSessionToken) {
      headers["X-Vani-Token"] = authSessionToken;
      if (!IS_LOCAL_HOST) headers.Authorization = `Bearer ${authSessionToken}`;
    }
    const fetchOpts = Object.assign({}, options, { headers });
    if (!IS_LOCAL_HOST) fetchOpts.credentials = "include";
    const trackSync = isTrackedPersistenceRoute(url);
    if (trackSync) {
      syncInFlightCount += 1;
      renderSyncPill("syncing");
    }
    try {
      const res = await fetch(apiUrl(url), fetchOpts);
      if ((res.status === 401 || res.status === 403) && !url.startsWith("/api/auth/")) {
        let bodyPeek = {};
        if (url.startsWith("/api/memories")) {
          bodyPeek = await res.clone().json().catch(() => ({}));
        }
        if (bodyPeek && bodyPeek.memoryLocked) {
          memorySessionToken = "";
          if (typeof lockMemorySection === "function") {
            lockMemorySection("Memory vault locked. Please re-verify to view memories.", { notifyBackend: false });
          }
          return res;
        }
        authSessionToken = "";
        memorySessionToken = "";
        isSessionUnlocked = false;
        if (typeof showLockScreen === "function") {
          showLockScreen("unlock", "Session expired. Please sign in again.");
        }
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

  async function memoryFetch(url, options = {}) {
    const headers = Object.assign({}, options.headers || {});
    if (memorySessionToken) {
      headers["X-Vani-Memory-Token"] = memorySessionToken;
    }
    return authFetch(url, Object.assign({}, options, { headers }));
  }

  // Clean Vector SVG Icon Templates (zero childish emojis inside controls)
  const SVG_ICONS = {
    heart: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>`,
    book: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>`,
    pause: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`,
    play: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 4 20 12 6 20 6 4"/></svg>`,
    stop: `<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>`,
    sendArrow: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12 7-7 7 7"/><path d="M12 19V5"/></svg>`,
    volumeOn: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>`,
    volumeOff: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" x2="16" y1="9" y2="15"/><line x1="16" x2="22" y1="9" y2="15"/></svg>`,
    trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>`,
    eye: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>`,
    eyeOff: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.526 13.526 0 0 0 2 12s3 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" x2="22" y1="2" y2="22"/></svg>`,
  };

  // Core DOM Elements
  const chatScroll = $("chatScroll");
  const chatDropZone = $("chatDropZone");
  const dropOverlay = $("dropOverlay");
  const entryMsg = $("entryMsg");
  const btnSend = $("btnSend");
  const btnMood = $("btnMood");
  const btnTopMenu = $("btnTopMenu");
  const topMenuWrap = $("topMenuWrap");
  const topMenuPopover = $("topMenuPopover");
  const btnQuickApps = $("btnQuickApps");
  const btnSettings = $("btnSettings");
  const btnStopSpeaking = $("btnStopSpeaking");
  const btnUpload = $("btnUpload");
  const filePicker = $("filePicker");
  const btnVoiceToggle = $("btnVoiceToggle");
  const btnHandsFree = $("btnHandsFree");
  const attachChip = $("attachChip");
  const attachThumb = $("attachThumb");
  const attachChipName = $("attachChipName");
  const btnRemoveAttach = $("btnRemoveAttach");
  const threeHeartBgEl = $("threeHeartBg");

  // Live Voice Dock & Dual Visualizer
  const micPopup = $("micPopup");
  const micPopupStatus = $("micPopupStatus");
  const micPopupSub = $("micPopupSub");
  const micWaveBars = $("micWaveBars");
  const btnMicPause = $("btnMicPause");
  const btnMicSendNow = $("btnMicSendNow");
  const btnMicCancel = $("btnMicCancel");
  const dualAudioViz = $("dualAudioViz");
  const dualVizBars = $("dualVizBars");
  const vizStateLabel = $("vizStateLabel");

  const thinkingBar = $("thinkingBar");
  const captionWords = $("captionWords");
  const avatarStateLabel = $("avatarStateLabel");
  const brandStatus = $("brandStatus");

  const pillPing = $("pillPing");
  const pillVoice = $("pillVoice");
  const pillCloud = $("pillCloud");
  const pillBattery = $("pillBattery");

  // Hover Pill & Description Popover
  const hoverPill = $("hoverPill");
  const hoverPillInfoBtn = $("hoverPillInfoBtn");
  const hoverPillName = $("hoverPillName");
  const infoPopover = $("infoPopover");
  const infoPopoverTitle = $("infoPopoverTitle");
  const infoPopoverClose = $("infoPopoverClose");
  const infoPopoverDesc = $("infoPopoverDesc");
  const infoPopoverShortcut = $("infoPopoverShortcut");

  // Modals
  const quickAppsModal = $("quickAppsModal");
  const btnOpenAllQuickApps = $("btnOpenAllQuickApps");
  const settingsModal = $("settingsModal");
  const tabBtnMemories = $("tabBtnMemories");
  const tabBtnSystem = $("tabBtnSystem");
  const tabBtnSecurity = $("tabBtnSecurity");
  const modalTabCaption = $("modalTabCaption");
  const tabBodyMemories = $("tabBodyMemories");
  const tabBodySystem = $("tabBodySystem");
  const tabBodySecurity = $("tabBodySecurity");
  const memShortPara = $("memShortPara");
  const memLongPara = $("memLongPara");
  const savedNotesList = $("savedNotesList");
  const entryNewMem = $("entryNewMem");
  const btnSaveMem = $("btnSaveMem");
  const sysStatsCard = $("sysStatsCard");
  const sysFeedback = $("sysFeedback");
  const sysLogsBox = $("sysLogsBox");

  const BUTTON_META = {
    topMenu: {
      name: "Workspace Menu",
      desc: "Opens Quick Apps, Settings, and Lock actions in one compact dropdown.",
    },
    mood: {
      name: "Mood Switcher",
      desc: "Toggles Vani's personality between Caring Partner mode and focused Study Buddy mode.",
    },
    quickApps: {
      name: "Quick Apps",
      desc: "Opens 1-click shortcuts to launch NxtWave, YouTube, Spotify, WhatsApp, or Calculator without extra passwords.",
    },
    settings: {
      name: "Settings & Memory",
      desc: "Opens Vani's Settings for Security Question, Recovery Code, Face ID, and Memories.",
    },
    stopSpeaking: {
      name: "Pause Speaking",
      desc: "Pauses or resumes Vani's current voice playback right from where she stopped.",
      shortcut: "Shortcut: Esc to stop",
    },
    upload: {
      name: "Upload File",
      desc: "Attaches a code file, PDF, or image to your message so Vani can read and analyze it.",
      shortcut: "Shortcut: Ctrl+U",
    },
    voiceToggle: {
      name: "Voice Output",
      desc: "Switches Vani's replies between spoken voice with text and silent text-only mode.",
    },
    handsFree: {
      name: "Hands-Free Mic",
      desc: "Keeps Vani listening in the background so you can talk hands-free while still typing in the chat box.",
      shortcut: "Shortcut: Ctrl+M",
    },
    send: {
      name: "Send Message",
      desc: "Sends your typed message and any attached file to Vani.",
      shortcut: "Shortcut: Enter",
    },
    stopResponse: {
      name: "Stop",
      desc: "Immediately stops Vani's current response and voice playback.",
      shortcut: "Shortcut: Esc",
    },
    removeAttach: {
      name: "Remove File",
      desc: "Detaches the currently selected file from your pending message.",
    },
    micPause: {
      name: "Pause / Resume Mic",
      desc: "Mutes or unmutes your microphone during a hands-free voice session without ending it.",
    },
    micSendNow: {
      name: "Send Voice Clip",
      desc: "Sends your recorded voice message to Vani right away instead of waiting 13 seconds.",
    },
    micStop: {
      name: "End Live Voice",
      desc: "Ends the hands-free voice session cleanly while keeping text chat active.",
      shortcut: "Shortcut: Ctrl+M",
    },
    closeModal: {
      name: "Close",
      desc: "Closes the current window and returns to chat.",
      shortcut: "Shortcut: Esc",
    },
    quickAppsSection: {
      name: "Quick Apps Launcher",
      desc: "Launches supported desktop apps and websites in 1 click without extra passwords.",
    },
    openAllApps: {
      name: "Open All Quick Apps",
      desc: "Stagger-launches every desktop app and Chrome website listed in Quick Apps cleanly.",
    },
    appNxtwave: {
      name: "NxtWave",
      desc: "Opens the NxtWave learning portal in Google Chrome.",
    },
    appLinkedin: {
      name: "LinkedIn",
      desc: "Opens LinkedIn in Google Chrome.",
    },
    appInstagram: {
      name: "Instagram",
      desc: "Opens Instagram in Google Chrome.",
    },
    appGithub: {
      name: "GitHub",
      desc: "Opens your GitHub profile in Google Chrome.",
    },
    appGmail: {
      name: "Gmail",
      desc: "Opens Gmail in Google Chrome.",
    },
    appSpeedtest: {
      name: "Speedtest",
      desc: "Opens Speedtest in Google Chrome to check internet speed.",
    },
    appAntigravity: {
      name: "Antigravity IDE",
      desc: "Launches the Antigravity IDE desktop app.",
    },
    appChrome: {
      name: "Google Chrome",
      desc: "Launches Google Chrome browser.",
    },
    appEdge: {
      name: "Microsoft Edge",
      desc: "Launches Microsoft Edge browser.",
    },
    appBrave: {
      name: "Brave Browser",
      desc: "Launches Brave Browser.",
    },
    appTerminal: {
      name: "Windows Terminal",
      desc: "Opens Windows Terminal for command-line work.",
    },
    appPowershell: {
      name: "PowerShell",
      desc: "Opens an interactive PowerShell console window.",
    },
    appCalculator: {
      name: "Calculator",
      desc: "Launches the Windows Calculator app.",
    },
    appCamera: {
      name: "Camera",
      desc: "Opens the Windows Camera app.",
    },
    appExplorer: {
      name: "File Explorer",
      desc: "Opens Windows File Explorer to browse local folders.",
    },
    appNotepad: {
      name: "Notepad",
      desc: "Launches Windows Notepad for quick text notes.",
    },
    appPaint: {
      name: "Paint",
      desc: "Launches Microsoft Paint for quick sketches and edits.",
    },
    appPhotos: {
      name: "Photos",
      desc: "Opens the Windows Photos viewer app.",
    },
    appSnippingtool: {
      name: "Snipping Tool",
      desc: "Opens Windows Snipping Tool to capture screen screenshots.",
    },
    appSettings: {
      name: "Windows Settings",
      desc: "Opens Windows 11 system Settings.",
    },
    appStore: {
      name: "Microsoft Store",
      desc: "Opens the Microsoft Store app.",
    },
    appTodo: {
      name: "Microsoft To Do",
      desc: "Opens Microsoft To Do to manage your tasks and reminders.",
    },
    appWeather: {
      name: "Weather",
      desc: "Opens the Windows Weather app.",
    },
    appLenovovantage: {
      name: "Lenovo Vantage",
      desc: "Launches Lenovo Vantage for hardware, battery, and cooling settings.",
    },
    appNahimic: {
      name: "Nahimic",
      desc: "Opens Nahimic audio tuning and speaker controls.",
    },
    appHillclimbracing: {
      name: "Hill Climb Racing",
      desc: "Launches Hill Climb Racing game.",
    },
    headerLock: {
      name: "Lock / Logout",
      desc: "Locks Vani immediately and revokes the active session token.",
    },
    exportBackup: {
      name: "Export Memory Backup",
      desc: "Downloads a JSON backup copy of all your memories and notes.",
    },
    lockMemory: {
      name: "Lock Memory",
      desc: "Immediately re-locks the Memory section and revokes memory access.",
    },
    appSpotify: {
      name: "Open Spotify",
      desc: "Launches the Spotify desktop app or opens Spotify Web in your browser.",
    },
    appYoutube: {
      name: "Open YouTube",
      desc: "Opens YouTube in Google Chrome.",
    },
    appWhatsapp: {
      name: "Open WhatsApp",
      desc: "Opens WhatsApp Desktop or WhatsApp Web in your browser.",
    },
    appVscode: {
      name: "Open VS Code",
      desc: "Launches Visual Studio Code.",
    },
    pillPing: {
      name: "Live Latency Ping",
      desc: "Shows live round-trip network latency in milliseconds.",
    },
    pillVoice: {
      name: "Voice Status",
      desc: "Shows whether Vani replies with spoken audio or silent text.",
    },
    pillCloud: {
      name: "Cloud Memory Sync",
      desc: "Shows whether lifetime cloud memory is synced or running locally.",
    },
    pillBattery: {
      name: "Laptop Battery",
      desc: "Displays your laptop's battery percentage and charging status.",
    },
    tabMemories: {
      name: "Personal Memories",
      desc: "Shows recent chats and lifetime memories formatted as readable paragraphs.",
    },
    tabSystem: {
      name: "System & Controls",
      desc: "Displays system stats, mic/voice diagnostics, and recent executed desktop or web actions.",
    },
    tabSecurity: {
      name: "Password & Security",
      desc: "Updates your Vani password, recovery code, security question, and offline Face ID.",
    },
    saveMemory: {
      name: "Remember Forever",
      desc: "Saves a new personal note into Vani's long-term memory.",
    },
    forgetMemory: {
      name: "Forget Note",
      desc: "Deletes this saved note permanently from memory.",
    },
    sysTestMic: {
      name: "Test Mic",
      desc: "Checks browser microphone permission and audio input readiness.",
    },
    sysTestVoice: {
      name: "Test Voice",
      desc: "Plays a short audio sample to verify Vani's voice output.",
    },
    sysFixSpotify: {
      name: "Fix Spotify",
      desc: "Closes hung Spotify background processes on Windows.",
    },
    sysClearChat: {
      name: "Clear Chat",
      desc: "Clears visible chat messages and resets the active session history.",
    },
  };

  // App State
  let currentMood = "study";
  let isMuted = false;
  let thinkingCount = 0;
  let isSpeakingState = false;
  let isVoicePlaybackActive = false;
  let responseEpoch = 0;
  let attachedFile = null;

  // Serial Turn Queue (guarantees typed & voice messages never collide)
  let turnQueueTail = Promise.resolve();
  function enqueueTurn(taskFn) {
    const next = turnQueueTail.then(taskFn, taskFn);
    turnQueueTail = next.catch(() => {});
    return next;
  }

  // Audio + Web Audio Analyser + Pause/Resume + Watchdog State
  let audioCtx = null;
  let currentAudio = null;
  let analyser = null;
  let dataArray = null;
  let freqArray = null;
  let activeCaptionWords = [];
  let speechSimRaf = null;
  let speechSimActive = false;
  let audioUsesAnalyser = false;
  let simSpeakLevel = 0;

  let isSpeechPaused = false;
  let pausedAudioTime = 0;
  let pausedSpeechMode = null;
  let activeAudioBlobUrl = null;
  let activeAudioCleanup = null;
  let activeSpeechResolve = null;
  let activeSpokenText = "";
  let blobRevokeCount = 0;
  let speechEpoch = 0;
  let lastAudioEvent = "none";
  let voiceTurnSeq = 0;
  let lastBargeInMs = null;
  let interimSpeechText = "";
  let recognitionRetryMs = 300;
  let recognitionRestartTimer = null;
  let activeSpeechWordPtr = 0;
  let activeSpeechPlaybackPlan = null;

  let thinkingWatchdogTimer = null;
  let speakingWatchdogTimer = null;
  let listeningWatchdogTimer = null;
  let activeTurnAbortController = null;
  let activeVoiceTurnAbortController = null;
  const activeSpeakAbortControllers = new Set();
  let recognitionRef = null;

  function getWatchdogMs() {
    const val = Number(window.VANI_WATCHDOG_MS);
    return Number.isFinite(val) && val >= 50 ? val : 30000;
  }

  function getSpeakTimeoutMs() {
    const val = Number(window.VANI_WATCHDOG_MS);
    return Number.isFinite(val) && val >= 50 ? val : 15000;
  }

  function getSpeakingWatchdogMs() {
    const val = Number(window.VANI_WATCHDOG_MS);
    return Number.isFinite(val) && val >= 50 ? val : 120000;
  }

  function createAbortError(message = "Request timed out") {
    const err = new Error(message);
    err.name = "AbortError";
    return err;
  }

  function isTimeoutOrAbortError(err) {
    if (!err) return false;
    if (err.name === "AbortError" || err.name === "TimeoutError") return true;
    return /timeout|timed out|abort/i.test(String(err.message || ""));
  }

  function clearThinkingWatchdog() {
    if (thinkingWatchdogTimer) {
      clearTimeout(thinkingWatchdogTimer);
      thinkingWatchdogTimer = null;
    }
  }

  function clearSpeakingWatchdog() {
    if (speakingWatchdogTimer) {
      clearTimeout(speakingWatchdogTimer);
      speakingWatchdogTimer = null;
    }
  }

  function armSpeakingWatchdog() {
    clearSpeakingWatchdog();
    if (isSpeechPaused) return;
    speakingWatchdogTimer = setTimeout(() => {
      speakingWatchdogTimer = null;
      if (!isSpeechPaused && (currentAudio || speechSimActive)) {
        stopSpeaking();
      }
    }, getSpeakingWatchdogMs());
  }

  function clearListeningWatchdog() {
    if (listeningWatchdogTimer) {
      clearTimeout(listeningWatchdogTimer);
      listeningWatchdogTimer = null;
    }
  }

  function armListeningWatchdog(expectedTurnSeq = voiceTurnSeq) {
    clearListeningWatchdog();
    listeningWatchdogTimer = setTimeout(() => {
      listeningWatchdogTimer = null;
      if (expectedTurnSeq !== voiceTurnSeq) return;
      if (handsFreeActive && !micPausedByUser && isProcessingVoiceTurn) {
        if (activeVoiceTurnAbortController) {
          try {
            activeVoiceTurnAbortController.abort(createAbortError("Listening watchdog recovered"));
          } catch {}
          activeVoiceTurnAbortController = null;
        }
        isProcessingVoiceTurn = false;
        setDockState("listening", "Listening", "Recovered cleanly. Speak anytime.");
        setVaniStatus("Listening");
        startUtteranceRecorder();
      }
    }, Math.max(getWatchdogMs(), 26000));
  }

  function resetTurnQueue() {
    turnQueueTail = Promise.resolve();
  }

  function isResponseBusy() {
    return thinkingCount > 0 || isSpeakingState || (isVoicePlaybackActive && !isSpeechPaused);
  }

  function syncComposerState() {
    const busy = isResponseBusy();
    if (entryMsg) {
      // Keep textarea always enabled so Simran can draft/edit/paste while Vani thinks or speaks
      entryMsg.disabled = false;
      entryMsg.classList.remove("is-disabled");
      entryMsg.setAttribute("aria-disabled", "false");
    }
    if (btnSend) {
      btnSend.dataset.mode = busy ? "stop" : "send";
      btnSend.dataset.tip = busy ? "stopResponse" : "send";
      btnSend.setAttribute("aria-label", busy ? "Stop response" : "Send Message");
      btnSend.classList.toggle("is-stop-mode", busy);
      const nextIconKey = busy ? "stop" : "send";
      if (btnSend.dataset.iconKey !== nextIconKey) {
        btnSend.innerHTML = busy ? SVG_ICONS.stop : SVG_ICONS.sendArrow;
        btnSend.dataset.iconKey = nextIconKey;
      }
      if (activeHoverTarget === btnSend && hoverPillName) {
        hoverPillName.textContent = busy ? BUTTON_META.stopResponse.name : BUTTON_META.send.name;
      }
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
      if (!isSpeakingState) {
        threeHeartBgEl.style.removeProperty("--heart-audio-pulse");
      }
    }
    const stageEl = $("stageViewport");
    if (stageEl) {
      stageEl.classList.toggle("is-speaking", isSpeakingState);
    }
    syncComposerState();
    updateVoicePill();
  }

  function createUserStopError() {
    const err = createAbortError("Stopped by user");
    err.userInterrupted = true;
    return err;
  }

  function stopAllResponseActivity({ focusInput = true } = {}) {
    responseEpoch += 1;
    if (activeTurnAbortController) {
      try {
        activeTurnAbortController.abort(createUserStopError());
      } catch {}
      activeTurnAbortController = null;
    }
    for (const ctrl of Array.from(activeSpeakAbortControllers)) {
      try {
        ctrl.abort(createUserStopError());
      } catch {}
    }
    activeSpeakAbortControllers.clear();

    clearThinkingWatchdog();
    thinkingCount = 0;
    thinkingBar.classList.add("hidden");
    window.vaniAvatar?.setThinking(false);
    window.vaniAvatar?.setAttentiveListening?.(false);

    voiceTurnSeq += 1;
    if (activeVoiceTurnAbortController) {
      try {
        activeVoiceTurnAbortController.abort(createUserStopError());
      } catch {}
      activeVoiceTurnAbortController = null;
    }
    isVoicePlaybackActive = false;
    isProcessingVoiceTurn = false;
    clearListeningWatchdog();
    resetTurnQueue();
    stopSpeaking();
    syncComposerState();

    if (focusInput && entryMsg && !entryMsg.disabled) {
      try { entryMsg.focus(); } catch {}
    }
  }

  async function authFetchWithTimeout(url, options = {}, timeoutMs = getWatchdogMs(), { trackAsTurn = true, trackAsSpeak = false } = {}) {
    const controller = new AbortController();
    if (trackAsTurn) {
      activeTurnAbortController = controller;
    }
    if (trackAsSpeak) {
      activeSpeakAbortControllers.add(controller);
    }
    const timer = setTimeout(() => controller.abort(createAbortError("Request timed out")), timeoutMs);
    try {
      return await authFetch(url, Object.assign({}, options, { signal: controller.signal }));
    } finally {
      clearTimeout(timer);
      if (trackAsTurn && activeTurnAbortController === controller) activeTurnAbortController = null;
      if (trackAsSpeak) activeSpeakAbortControllers.delete(controller);
    }
  }

  const pendingPrefetchedBlobUrls = new Set();

  function revokeActiveBlobUrl() {
    if (activeAudioBlobUrl) {
      pendingPrefetchedBlobUrls.delete(activeAudioBlobUrl);
      try {
        URL.revokeObjectURL(activeAudioBlobUrl);
        blobRevokeCount += 1;
      } catch {}
      activeAudioBlobUrl = null;
    }
    if (activeAudioCleanup) {
      try { activeAudioCleanup(); } catch {}
      activeAudioCleanup = null;
    }
  }

  function revokeAllPrefetchedBlobUrls() {
    for (const url of Array.from(pendingPrefetchedBlobUrls)) {
      try {
        URL.revokeObjectURL(url);
        blobRevokeCount += 1;
      } catch {}
    }
    pendingPrefetchedBlobUrls.clear();
  }

  // Calibrated Live Voice VAD State
  let handsFreeActive = false;
  let micPausedByUser = false;
  let micStream = null;
  let micAnalyser = null;
  let micTimeData = null;
  let micFreqData = null;
  let micLiveLevel = 0;
  let ambientFloor = 0.015;
  let calibratingUntil = 0;
  let calibrationSamples = [];
  let mediaRecorder = null;
  let recordedChunks = [];
  let vadRafId = null;
  let speechDetected = false;
  let consecutiveSpeechFrames = 0;
  let consecutiveBargeFrames = 0;
  let peakUtteranceRms = 0;
  let speechStartedAt = 0;
  let silenceStartedAt = 0;
  let isProcessingVoiceTurn = false;

  // Hover Pill State
  let activeTipKey = null;
  let activeHoverTarget = null;
  let hoverHideTimer = null;

  function ensureAudioUnlocked() {
    try {
      if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) audioCtx = new AC();
      }
      if (audioCtx && audioCtx.state === "suspended") {
        return Promise.race([
          audioCtx.resume().catch(() => {}),
          new Promise((r) => setTimeout(r, 80)),
        ]);
      }
    } catch {}
    return Promise.resolve();
  }
  document.addEventListener("pointerdown", ensureAudioUnlocked, { passive: true });
  document.addEventListener("keydown", ensureAudioUnlocked, { passive: true });

  // -------------------------------------------------------------------------
  // Interactive Hover Pill (i | Button Name) + 200ms Persistence + Popover
  // -------------------------------------------------------------------------
  function positionFloatingBox(el, anchorRect, preferAbove = true) {
    el.style.left = "0px";
    el.style.top = "0px";
    const boxRect = el.getBoundingClientRect();
    let left = anchorRect.left + anchorRect.width / 2 - boxRect.width / 2;
    left = Math.max(10, Math.min(window.innerWidth - boxRect.width - 10, left));

    let top = preferAbove ? anchorRect.top - boxRect.height - 10 : anchorRect.bottom + 10;
    if (top < 8) top = anchorRect.bottom + 10;
    if (top + boxRect.height > window.innerHeight - 8) {
      top = Math.max(8, anchorRect.top - boxRect.height - 10);
    }
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  }

  function showHoverPillFor(btn) {
    const key = btn?.dataset?.tip;
    const meta = key && BUTTON_META[key];
    if (!meta) return;

    clearTimeout(hoverHideTimer);
    activeTipKey = key;
    activeHoverTarget = btn;
    hoverPillName.textContent = meta.name;
    hoverPill.classList.remove("hidden");
    positionFloatingBox(hoverPill, btn.getBoundingClientRect(), true);
  }

  function scheduleHideHoverPill() {
    clearTimeout(hoverHideTimer);
    hoverHideTimer = setTimeout(() => {
      if (infoPopover.classList.contains("hidden")) {
        hoverPill.classList.add("hidden");
      }
    }, 200);
  }

  function openInfoPopoverForActive() {
    const meta = activeTipKey && BUTTON_META[activeTipKey];
    if (!meta) return;
    infoPopoverTitle.textContent = meta.name;
    infoPopoverDesc.textContent = meta.desc;
    if (meta.shortcut) {
      infoPopoverShortcut.textContent = meta.shortcut;
      infoPopoverShortcut.classList.remove("hidden");
    } else {
      infoPopoverShortcut.classList.add("hidden");
    }
    infoPopover.classList.remove("hidden");
    const anchor = hoverPill.classList.contains("hidden") && activeHoverTarget
      ? activeHoverTarget.getBoundingClientRect()
      : hoverPill.getBoundingClientRect();
    positionFloatingBox(infoPopover, anchor, anchor.top > 180);
  }

  function closeTooltips() {
    clearTimeout(hoverHideTimer);
    infoPopover.classList.add("hidden");
    hoverPill.classList.add("hidden");
  }

  document.addEventListener("pointerover", (e) => {
    const btn = e.target.closest?.("[data-tip]");
    if (btn) showHoverPillFor(btn);
  });
  document.addEventListener("pointerout", (e) => {
    const btn = e.target.closest?.("[data-tip]");
    if (btn && !btn.contains(e.relatedTarget)) scheduleHideHoverPill();
  });
  hoverPill.addEventListener("pointerenter", () => clearTimeout(hoverHideTimer));
  hoverPill.addEventListener("pointerleave", scheduleHideHoverPill);
  hoverPillInfoBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    openInfoPopoverForActive();
  });
  infoPopoverClose.addEventListener("click", closeTooltips);
  document.addEventListener("pointerdown", (e) => {
    if (!infoPopover.classList.contains("hidden")) {
      if (!infoPopover.contains(e.target) && !hoverPill.contains(e.target)) {
        closeTooltips();
      }
    }
  });

  // -------------------------------------------------------------------------
  // Dual-State Live Audio Visualizer (60 FPS)
  // -------------------------------------------------------------------------
  function renderDualVisualizer(now) {
    requestAnimationFrame(renderDualVisualizer);
    const vaniLevel = window.vaniAudioLevel || 0;
    const audioPlaying = Boolean(currentAudio && !currentAudio.paused && !currentAudio.ended);
    const hasOutputAudio = (audioPlaying || simSpeakLevel > 0.025) && vaniLevel > 0.025;
    const isMicHearing = handsFreeActive && !micPausedByUser && !audioPlaying && speechDetected && micLiveLevel > 0.03;

    let state = "idle";
    let label = handsFreeActive
      ? (micPausedByUser ? "Mic paused" : "Live Voice listening")
      : "Ready for voice or text";
    let level = 0;

    if (hasOutputAudio) {
      state = "vani";
      label = "Vani is speaking";
      level = vaniLevel;
    } else if (isMicHearing) {
      state = "mic";
      label = "Hearing your voice";
      level = Math.min(1, micLiveLevel * 4.5);
    } else if (audioPlaying) {
      state = "vani";
      label = "Vani is speaking";
      level = 0;
    }

    dualAudioViz.setAttribute("data-state", state);
    vizStateLabel.textContent = label;

    const bars = dualVizBars.querySelectorAll(".viz-bar");
    bars.forEach((bar, i) => {
      if (level <= 0.025) {
        // Strictly flat in silence with zero phantom pulsing
        bar.style.height = "4px";
      } else {
        const wave = 0.45 + 0.55 * Math.sin(now * 0.015 + i * 0.85);
        const h = Math.max(4, Math.min(22, Math.round(4 + level * 18 * wave)));
        bar.style.height = `${h}px`;
      }
    });
  }
  requestAnimationFrame(renderDualVisualizer);

  // -------------------------------------------------------------------------
  // Chat Rendering, Captions & Playback
  // -------------------------------------------------------------------------
  let lastRenderedDateKey = null;

  function resolveMessageTimestamp(timeLabel = null, createdAt = null) {
    let dt = null;
    if (createdAt) {
      const d = new Date(createdAt);
      if (!Number.isNaN(d.getTime())) dt = d;
    }
    if (!dt && timeLabel) {
      const parsed = new Date(timeLabel);
      if (!Number.isNaN(parsed.getTime())) dt = parsed;
    }
    if (!dt) dt = new Date();

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfMsg = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime();
    const dayDiff = Math.round((startOfToday - startOfMsg) / 86400000);

    const dateKey = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
    let dateLabel;
    if (dayDiff === 0) dateLabel = "Today";
    else if (dayDiff === 1) dateLabel = "Yesterday";
    else {
      dateLabel = dt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    }

    const timeText = dt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false });
    return { dateKey, dateLabel, timeText };
  }

  // -------------------------------------------------------------------------
  // Per-Mode Chat Transcript Store (Study Buddy vs Caring Partner)
  // -------------------------------------------------------------------------
  const MODE_CHAT_STORAGE_KEY = "vani_mode_chats_v1";
  const MAX_STORED_MODE_MESSAGES = 80;
  let modeChats = { study: [], partner: [] };
  let recallHighlightTimer = null;

  function loadStoredModeChats() {
    try {
      try { localStorage.removeItem(["tuin", "mode", "chats", "v1"].join("_")); } catch {}
      const raw = localStorage.getItem(MODE_CHAT_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        if (Array.isArray(parsed.study)) modeChats.study = parsed.study.slice(-MAX_STORED_MODE_MESSAGES);
        if (Array.isArray(parsed.partner)) modeChats.partner = parsed.partner.slice(-MAX_STORED_MODE_MESSAGES);
      }
    } catch {}
  }

  function saveStoredModeChats() {
    try {
      localStorage.setItem(MODE_CHAT_STORAGE_KEY, JSON.stringify({
        study: modeChats.study.slice(-MAX_STORED_MODE_MESSAGES),
        partner: modeChats.partner.slice(-MAX_STORED_MODE_MESSAGES),
      }));
    } catch {}
  }

  loadStoredModeChats();

  function setVaniStatus(label) {
    brandStatus.textContent = "VANI";
    avatarStateLabel.textContent = label;
  }

  let autoScrollRafId = null;
  function scrollChatToBottom(smooth = true) {
    if (!chatScroll) return;
    chatScroll.scrollTop = chatScroll.scrollHeight;
    if (autoScrollRafId) cancelAnimationFrame(autoScrollRafId);
    autoScrollRafId = requestAnimationFrame(() => {
      autoScrollRafId = requestAnimationFrame(() => {
        autoScrollRafId = null;
        if (!chatScroll) return;
        const targetTop = chatScroll.scrollHeight;
        if (smooth && typeof chatScroll.scrollTo === "function") {
          try {
            chatScroll.scrollTo({ top: targetTop, behavior: "smooth" });
          } catch {}
        }
        chatScroll.scrollTop = targetTop;
      });
    });
  }

  function appendBubbleElement(sender, message, isVani = true, timeLabel = null, createdAt = null) {
    const { dateKey, dateLabel, timeText } = resolveMessageTimestamp(timeLabel, createdAt);
    if (dateKey !== lastRenderedDateKey) {
      lastRenderedDateKey = dateKey;
      const divider = document.createElement("div");
      divider.className = "chat-date-divider";
      const pill = document.createElement("span");
      pill.textContent = dateLabel;
      divider.appendChild(pill);
      chatScroll.appendChild(divider);
    }

    const row = document.createElement("div");
    row.className = `chat-row ${isVani ? "vani" : "simran"}`;

    const bubble = document.createElement("div");
    bubble.className = "chat-bubble";

    const hdr = document.createElement("div");
    hdr.className = "bubble-header";
    hdr.textContent = isVani ? "VANI" : sender;

    const body = document.createElement("div");
    body.className = "bubble-body";
    body.textContent = String(message || "").trim();

    const meta = document.createElement("div");
    meta.className = "bubble-meta";
    const tSpan = document.createElement("span");
    tSpan.textContent = timeText;
    meta.appendChild(tSpan);

    bubble.appendChild(hdr);
    bubble.appendChild(body);
    bubble.appendChild(meta);
    row.appendChild(bubble);
    chatScroll.appendChild(row);
    scrollChatToBottom(true);
    return row;
  }

  function addChatBubble(sender, message, isVani = true, timeLabel = null, createdAt = null, opts = {}) {
    const targetMode = opts.mode === "partner" ? "partner" : opts.mode === "study" ? "study" : currentMood;
    const record = opts.record !== false;
    if (record) {
      const list = modeChats[targetMode] || (modeChats[targetMode] = []);
      list.push({
        role: isVani ? "assistant" : "user",
        sender: isVani ? "VANI" : sender,
        message: String(message || "").trim(),
        timeLabel: timeLabel || null,
        createdAt: createdAt || new Date().toISOString(),
        isVani: Boolean(isVani),
      });
      if (list.length > MAX_STORED_MODE_MESSAGES) {
        modeChats[targetMode] = list.slice(-MAX_STORED_MODE_MESSAGES);
      }
      saveStoredModeChats();
    }
    if (targetMode !== currentMood) return null;
    return appendBubbleElement(sender, message, isVani, timeLabel, createdAt);
  }

  function renderChatForMode(targetMood, { scrollToLastUser = false } = {}) {
    const mode = targetMood === "partner" ? "partner" : "study";
    chatScroll.innerHTML = "";
    lastRenderedDateKey = null;
    const list = modeChats[mode] || [];
    if (list.length === 0) {
      const emptyMsg = mode === "study"
        ? "Study Buddy mode ready! Ask coding, DSA, math, or coursework questions anytime."
        : "Partner Mode ready! Tell me how your day is going, meri jaan.";
      appendBubbleElement("VANI", emptyMsg, true, null, null);
      return null;
    }
    let lastUserRow = null;
    for (const item of list) {
      const row = appendBubbleElement(
        item.isVani ? "VANI" : (item.sender || "Vani's Sweetheart Simran"),
        item.message,
        item.isVani,
        item.timeLabel,
        item.createdAt
      );
      if (!item.isVani) lastUserRow = row;
    }
    if (scrollToLastUser && lastUserRow) {
      chatScroll.querySelectorAll(".is-last-user-recall").forEach((el) => el.classList.remove("is-last-user-recall"));
      lastUserRow.classList.add("is-last-user-recall");
      try {
        lastUserRow.scrollIntoView({ block: "center", behavior: "smooth" });
      } catch {
        chatScroll.scrollTop = Math.max(0, lastUserRow.offsetTop - 40);
      }
      clearTimeout(recallHighlightTimer);
      recallHighlightTimer = setTimeout(() => {
        lastUserRow.classList.remove("is-last-user-recall");
      }, 2200);
    } else {
      scrollChatToBottom(false);
    }
    return lastUserRow;
  }

  function pushThinking(delta) {
    thinkingCount = Math.max(0, thinkingCount + delta);
    const show = thinkingCount > 0;
    thinkingBar.classList.toggle("hidden", !show);
    window.vaniAvatar?.setThinking(show);
    syncComposerState();
    scrollChatToBottom(false);
    if (show) {
      setVaniStatus("Thinking...");
      clearThinkingWatchdog();
      thinkingWatchdogTimer = setTimeout(() => {
        thinkingWatchdogTimer = null;
        if (thinkingCount > 0) {
          thinkingCount = 0;
          thinkingBar.classList.add("hidden");
          window.vaniAvatar?.setThinking(false);
          if (activeTurnAbortController) {
            try { activeTurnAbortController.abort(createAbortError("Watchdog timeout")); } catch {}
            activeTurnAbortController = null;
          }
          resetTurnQueue();
          isProcessingVoiceTurn = false;
          syncComposerState();
          setVaniStatus(handsFreeActive ? (micPausedByUser ? "Mic Paused" : "Listening") : "Online");
        }
      }, getWatchdogMs());
    } else {
      clearThinkingWatchdog();
    }
  }

  function renderCaptions(words, activeIndex) {
    captionWords.innerHTML = "";
    if (!words || words.length === 0) {
      const span = document.createElement("span");
      span.className = "word-upcoming";
      span.textContent = "Waiting for your voice, my sweet Simran...";
      captionWords.appendChild(span);
      return;
    }
    words.forEach((word, i) => {
      const span = document.createElement("span");
      span.textContent = word + (i < words.length - 1 ? " " : "");
      if (i < activeIndex) span.className = "word-spoken";
      else if (i === activeIndex) span.className = "word-current";
      else span.className = "word-upcoming";
      captionWords.appendChild(span);
    });
    const curEl = captionWords.querySelector(".word-current");
    if (curEl) curEl.scrollIntoView({ block: "nearest" });
  }

  function base64ToBlobUrl(b64, mime = "audio/wav") {
    const cleanB64 = String(b64 || "").replace(/\s+/g, "");
    const bin = atob(cleanB64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const blob = new Blob([bytes], { type: mime });
    return URL.createObjectURL(blob);
  }

  function updateSpeakControlUi(state = "idle") {
    if (!btnStopSpeaking) return;
    if (state === "paused") {
      btnStopSpeaking.innerHTML = SVG_ICONS.play;
      btnStopSpeaking.classList.add("accent");
      btnStopSpeaking.setAttribute("aria-label", "Resume Speaking");
      BUTTON_META.stopSpeaking.name = "Resume Speaking";
    } else {
      btnStopSpeaking.innerHTML = SVG_ICONS.pause;
      btnStopSpeaking.classList.remove("accent");
      btnStopSpeaking.setAttribute("aria-label", "Pause Speaking");
      BUTTON_META.stopSpeaking.name = "Pause Speaking";
    }
    if (activeTipKey === "stopSpeaking" && hoverPillName) {
      hoverPillName.textContent = BUTTON_META.stopSpeaking.name;
    }
    updateVoicePill();
  }

  function stopSpeaking() {
    speechEpoch += 1;
    clearSpeakingWatchdog();
    speechSimActive = false;
    isVoicePlaybackActive = false;
    audioUsesAnalyser = false;
    isSpeechPaused = false;
    pausedAudioTime = 0;
    pausedSpeechMode = null;
    if (currentAudio) {
      try {
        currentAudio.pause();
        currentAudio.currentTime = 0;
      } catch {}
      currentAudio = null;
    }
    revokeActiveBlobUrl();
    revokeAllPrefetchedBlobUrls();
    if (speechSimRaf) {
      cancelAnimationFrame(speechSimRaf);
      speechSimRaf = null;
    }
    simSpeakLevel = 0;
    try {
      window.speechSynthesis?.cancel();
    } catch {}
    window.VaniLipSync?.stop();
    window.vaniAudioLevel = 0;
    setSpeakingActiveState(false);
    updateSpeakControlUi("idle");
    if (activeSpeechResolve) {
      const done = activeSpeechResolve;
      activeSpeechResolve = null;
      try { done(); } catch {}
    }
    if (activeCaptionWords.length > 0) {
      renderCaptions(activeCaptionWords, activeCaptionWords.length);
    }
    setVaniStatus(handsFreeActive ? (micPausedByUser ? "Mic Paused" : "Listening") : "Online");
  }

  async function pauseOrResumeSpeaking() {
    if (!isSpeechPaused) {
      if (currentAudio && !currentAudio.paused && !currentAudio.ended) {
        pausedAudioTime = currentAudio.currentTime || 0;
        isSpeechPaused = true;
        pausedSpeechMode = "audio";
        clearSpeakingWatchdog();
        currentAudio.pause();
        window.VaniLipSync?.stop();
        window.vaniAudioLevel = 0;
        setSpeakingActiveState(false);
        setVaniStatus("Speech Paused");
        updateSpeakControlUi("paused");
        return;
      }
      if (pausedSpeechMode === "speechSynthesis" && "speechSynthesis" in window && window.speechSynthesis.speaking) {
        isSpeechPaused = true;
        speechSimActive = false;
        clearSpeakingWatchdog();
        if (speechSimRaf) {
          cancelAnimationFrame(speechSimRaf);
          speechSimRaf = null;
        }
        try { window.speechSynthesis.pause(); } catch {}
        window.VaniLipSync?.stop();
        window.vaniAudioLevel = 0;
        setSpeakingActiveState(false);
        setVaniStatus("Speech Paused");
        updateSpeakControlUi("paused");
      }
      return;
    }

    if (pausedSpeechMode === "audio" && currentAudio) {
      await ensureAudioUnlocked();
      isSpeechPaused = false;
      try {
        if (Number.isFinite(pausedAudioTime) && pausedAudioTime >= 0) {
          currentAudio.currentTime = pausedAudioTime;
        }
      } catch {}
      setVaniStatus("Speaking");
      updateSpeakControlUi("playing");
      window.VaniLipSync?.startUtterance(activeSpokenText || activeCaptionWords.join(" "));
      setSpeakingActiveState(true);
      armSpeakingWatchdog();
      currentAudio.play().then(() => {
        requestAnimationFrame(pumpAnalyser);
      }).catch(() => {
        stopSpeaking();
      });
      return;
    }

    if (pausedSpeechMode === "speechSynthesis" && "speechSynthesis" in window) {
      isSpeechPaused = false;
      speechSimActive = true;
      setVaniStatus("Speaking");
      updateSpeakControlUi("playing");
      window.VaniLipSync?.startUtterance(activeSpokenText || activeCaptionWords.join(" "));
      setSpeakingActiveState(true);
      armSpeakingWatchdog();
      const startedAt = performance.now();
      const pumpSim = (now) => {
        if (!speechSimActive) return;
        const t = (now - startedAt) / 1000;
        simSpeakLevel = Math.max(0.20, Math.min(0.70, 0.42 + 0.22 * Math.sin(t * 14.5) + 0.10 * Math.cos(t * 23.0)));
        const lip = window.VaniLipSync?.tick({ simSpeechLevel: simSpeakLevel });
        window.vaniAudioLevel = lip ? lip.audioLevel : simSpeakLevel;
        if (threeHeartBgEl && isSpeakingState) {
          threeHeartBgEl.style.setProperty("--heart-audio-pulse", (window.vaniAudioLevel * 0.055).toFixed(4));
        }
        speechSimRaf = requestAnimationFrame(pumpSim);
      };
      speechSimRaf = requestAnimationFrame(pumpSim);
      try { window.speechSynthesis.resume(); } catch {}
    }
  }

  function pumpAnalyser(now) {
    if (!currentAudio || currentAudio.paused || currentAudio.ended) {
      window.VaniLipSync?.stop();
      window.vaniAudioLevel = 0;
      setSpeakingActiveState(false);
      return;
    }
    if (window.VaniLipSync) {
      const lip = audioUsesAnalyser
        ? window.VaniLipSync.tick({
            audio: currentAudio,
            analyser,
            timeData: dataArray,
            freqData: freqArray,
          })
        : window.VaniLipSync.tick({
            audio: currentAudio,
            simSpeechLevel: Math.max(0.24, Math.min(0.68, 0.42 + 0.22 * Math.sin((now || performance.now()) * 0.015))),
          });
      window.vaniAudioLevel = lip.audioLevel;
    } else if (analyser && dataArray && audioUsesAnalyser) {
      analyser.getByteTimeDomainData(dataArray);
      let sum = 0;
      for (let i = 0; i < dataArray.length; i++) {
        const v = (dataArray[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / dataArray.length);
      window.vaniAudioLevel = rms < 0.012 ? 0 : Math.min(1, Math.pow((rms - 0.012) * 4.8, 0.72));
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

  function splitClientSentences(text) {
    const clean = String(text || "").trim();
    if (!clean) return [];
    return clean
      .split(/(?<=[.!?।])\s+|\r?\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  function buildSpeechPlaybackPlan(fullText, extraSentences = []) {
    const firstItems = splitClientSentences(fullText);
    const sentences = extraSentences.length > 0
      ? [firstItems[0] || String(fullText || "").trim(), ...extraSentences].filter(Boolean)
      : (firstItems.length > 0 ? firstItems : [String(fullText || "").trim()].filter(Boolean));
    const totalChars = sentences.reduce((acc, s) => acc + s.length, 0) || 1;
    return {
      fullReply: String(fullText || "").trim(),
      sentences,
      completedChars: 0,
      totalChars,
      activeIndex: 0,
    };
  }

  function computeSpokenPrefixSnapshot() {
    const plan = activeSpeechPlaybackPlan;
    const fullReply = (plan && plan.fullReply) || String(activeCaptionWords.join(" ") || activeSpokenText || "").trim();
    if (!fullReply) {
      return { spokenPrefix: "", spokenRatio: 0, fullReply: "", interrupted: true };
    }
    let chunkRatio = 0.35;
    if (currentAudio && Number.isFinite(currentAudio.duration) && currentAudio.duration > 0.05) {
      chunkRatio = Math.min(1, Math.max(0, (currentAudio.currentTime || 0) / currentAudio.duration));
    } else if (activeCaptionWords.length > 0) {
      chunkRatio = Math.min(1, Math.max(0, (activeSpeechWordPtr + 1) / activeCaptionWords.length));
    }
    if (!plan || !plan.sentences.length) {
      const words = fullReply.split(/\s+/).filter(Boolean);
      const keep = Math.max(1, Math.round(words.length * chunkRatio));
      return {
        spokenPrefix: words.slice(0, keep).join(" "),
        spokenRatio: Math.round(chunkRatio * 1000) / 1000,
        fullReply,
        interrupted: true,
      };
    }
    const activeSentence = plan.sentences[plan.activeIndex] || "";
    const priorText = plan.sentences.slice(0, plan.activeIndex).join(" ").trim();
    const activeWords = activeSentence.split(/\s+/).filter(Boolean);
    const keepWords = activeWords.length > 0
      ? Math.max(plan.activeIndex === 0 ? 1 : 0, Math.round(activeWords.length * chunkRatio))
      : 0;
    const partialChunk = activeWords.slice(0, keepWords).join(" ").trim();
    const spokenPrefix = [priorText, partialChunk].filter(Boolean).join(" ").trim();
    const overallRatio = Math.min(
      1,
      Math.max(0, (plan.completedChars + activeSentence.length * chunkRatio) / plan.totalChars)
    );
    return {
      spokenPrefix,
      spokenRatio: Math.round(overallRatio * 1000) / 1000,
      fullReply,
      interrupted: true,
    };
  }

  async function fetchSpeakBlobUrl(sentenceText, expectedEpoch, prosodyTone = "") {
    if (!sentenceText || expectedEpoch !== speechEpoch) return null;
    try {
      const payload = { text: sentenceText, mood: currentMood };
      if (prosodyTone) payload.tone = prosodyTone;
      const res = await authFetchWithTimeout(
        "/api/speak",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
        getSpeakTimeoutMs(),
        { trackAsTurn: false, trackAsSpeak: true }
      );
      if (expectedEpoch !== speechEpoch) return null;
      if (res.ok && res.headers.get("Content-Type")?.includes("audio")) {
        const blob = await res.blob();
        if (expectedEpoch !== speechEpoch) return null;
        const objUrl = URL.createObjectURL(blob);
        pendingPrefetchedBlobUrls.add(objUrl);
        return objUrl;
      }
    } catch {}
    return null;
  }

  async function speakWithBrowserTts(text, myEpoch) {
    if (myEpoch !== speechEpoch || !text) return;
    if ("speechSynthesis" in window) {
      await new Promise((resolve) => {
        activeSpeechResolve = resolve;
        pausedSpeechMode = "speechSynthesis";
        const utter = new SpeechSynthesisUtterance(text);
        utter.lang = "en-IN";
        utter.rate = 1.02;
        utter.pitch = 1.1;
        let wordPtr = 0;
        speechSimActive = true;
        utter.onstart = () => {
          if (myEpoch !== speechEpoch || !speechSimActive) return;
          setVaniStatus("Speaking");
          updateSpeakControlUi("playing");
          window.VaniLipSync?.startUtterance(text);
          setSpeakingActiveState(true);
          armSpeakingWatchdog();
          const startedAt = performance.now();
          const pumpSim = (now) => {
            if (myEpoch !== speechEpoch || !speechSimActive) return;
            const t = (now - startedAt) / 1000;
            simSpeakLevel = Math.max(0.20, Math.min(0.70, 0.42 + 0.22 * Math.sin(t * 14.5) + 0.10 * Math.cos(t * 23.0)));
            const lip = window.VaniLipSync?.tick({ simSpeechLevel: simSpeakLevel });
            window.vaniAudioLevel = lip ? lip.audioLevel : simSpeakLevel;
            if (threeHeartBgEl && isSpeakingState) {
              threeHeartBgEl.style.setProperty("--heart-audio-pulse", (window.vaniAudioLevel * 0.055).toFixed(4));
            }
            speechSimRaf = requestAnimationFrame(pumpSim);
          };
          speechSimRaf = requestAnimationFrame(pumpSim);
        };
        utter.onboundary = () => {
          if (myEpoch !== speechEpoch) return;
          wordPtr = Math.min(activeCaptionWords.length - 1, wordPtr + 1);
          activeSpeechWordPtr = wordPtr;
          renderCaptions(activeCaptionWords, wordPtr);
        };
        utter.onpause = () => {
          if (myEpoch !== speechEpoch) return;
          if (isSpeechPaused) {
            window.VaniLipSync?.stop();
            window.vaniAudioLevel = 0;
            setSpeakingActiveState(false);
          } else {
            stopSpeaking();
          }
        };
        utter.onend = () => {
          if (myEpoch !== speechEpoch) return;
          stopSpeaking();
        };
        utter.onerror = () => {
          if (myEpoch !== speechEpoch) return;
          stopSpeaking();
        };
        window.speechSynthesis.speak(utter);
      });
    } else {
      stopSpeaking();
    }
  }

  async function playVoiceReply(
    text,
    audioBase64 = null,
    audioMime = "audio/wav",
    serverTtsFallback = false,
    remainingSentences = [],
    remainingSentenceTones = []
  ) {
    if (isMuted || !text) return;
    stopSpeaking();
    const myEpoch = speechEpoch;
    isVoicePlaybackActive = true;
    activeSpeechWordPtr = 0;
    syncComposerState();

    activeSpokenText = String(text || "").trim();
    activeCaptionWords = activeSpokenText.split(/\s+/).filter(Boolean);
    renderCaptions(activeCaptionWords, 0);

    const extraSentences = Array.isArray(remainingSentences)
      ? remainingSentences.map((s) => String(s || "").trim()).filter(Boolean)
      : [];
    const extraTones = Array.isArray(remainingSentenceTones)
      ? remainingSentenceTones.map((t) => String(t || "").trim())
      : [];
    activeSpeechPlaybackPlan = buildSpeechPlaybackPlan(activeSpokenText, extraSentences);

    try {
      if (audioBase64) {
        const mime = /^audio\/[a-z0-9.+-]+$/i.test(String(audioMime))
          ? audioMime
          : "audio/wav";
        const objUrl = base64ToBlobUrl(audioBase64, mime);
        activeAudioBlobUrl = objUrl;

        // Immediately pre-fetch sentences 2..N in parallel while sentence 1 starts playing
        const remainingTasks = extraSentences.map((s, idx) =>
          fetchSpeakBlobUrl(s, myEpoch, extraTones[idx] || "")
        );
        await playAudioUrl(objUrl, null, text, myEpoch, {
          isFinalInQueue: remainingTasks.length === 0,
        });
        if (activeSpeechPlaybackPlan && activeSpeechPlaybackPlan.sentences[0]) {
          activeSpeechPlaybackPlan.completedChars += activeSpeechPlaybackPlan.sentences[0].length;
          activeSpeechPlaybackPlan.activeIndex = 1;
        }

        for (let i = 0; i < remainingTasks.length; i++) {
          if (myEpoch !== speechEpoch) return;
          const nextUrl = await remainingTasks[i];
          if (myEpoch !== speechEpoch) return;
          if (!nextUrl) {
            await speakWithBrowserTts(extraSentences.slice(i).join(" "), myEpoch);
            return;
          }
          if (activeSpeechPlaybackPlan) {
            activeSpeechPlaybackPlan.activeIndex = i + 1;
          }
          activeAudioBlobUrl = nextUrl;
          await playAudioUrl(nextUrl, null, extraSentences[i], myEpoch, {
            isFinalInQueue: i === remainingTasks.length - 1,
          });
          if (activeSpeechPlaybackPlan && extraSentences[i]) {
            activeSpeechPlaybackPlan.completedChars += extraSentences[i].length;
          }
        }
        return;
      }

      if (myEpoch !== speechEpoch) return;

      if (!serverTtsFallback) {
        const sentences = splitClientSentences(text);
        if (sentences.length > 0) {
          activeSpeechPlaybackPlan = buildSpeechPlaybackPlan(activeSpokenText, sentences.slice(1));
          const chunkTasks = sentences.map((s) => fetchSpeakBlobUrl(s, myEpoch));
          for (let i = 0; i < chunkTasks.length; i++) {
            if (myEpoch !== speechEpoch) return;
            const url = await chunkTasks[i];
            if (myEpoch !== speechEpoch) return;
            if (!url) {
              await speakWithBrowserTts(sentences.slice(i).join(" "), myEpoch);
              return;
            }
            if (activeSpeechPlaybackPlan) {
              activeSpeechPlaybackPlan.activeIndex = i;
            }
            activeAudioBlobUrl = url;
            await playAudioUrl(url, null, sentences[i], myEpoch, {
              isFinalInQueue: i === chunkTasks.length - 1,
            });
            if (activeSpeechPlaybackPlan && sentences[i]) {
              activeSpeechPlaybackPlan.completedChars += sentences[i].length;
            }
          }
          return;
        }
      }

      await speakWithBrowserTts(text, myEpoch);
    } finally {
      if (myEpoch === speechEpoch && !isSpeechPaused) {
        isVoicePlaybackActive = false;
        setSpeakingActiveState(false);
      }
      syncComposerState();
    }
  }

  async function playAudioUrl(
    url,
    onCleanup = null,
    spokenText = "",
    expectedEpoch = speechEpoch,
    { isFinalInQueue = true } = {}
  ) {
    await ensureAudioUnlocked();
    if (expectedEpoch !== speechEpoch) {
      if (url && url.startsWith("blob:")) {
        pendingPrefetchedBlobUrls.delete(url);
        try { URL.revokeObjectURL(url); blobRevokeCount += 1; } catch {}
      }
      return;
    }
    return new Promise((resolve) => {
      activeSpeechResolve = resolve;
      activeAudioCleanup = onCleanup;
      activeSpokenText = String(spokenText || activeCaptionWords.join(" ")).trim();
      pausedSpeechMode = "audio";
      isSpeechPaused = false;
      pausedAudioTime = 0;

      // Pause & discard any active mic capture while Vani speaks (echo isolation)
      if (mediaRecorder && mediaRecorder.state === "recording") {
        try {
          mediaRecorder._markDiscard?.();
          mediaRecorder.stop();
        } catch {}
      }

      const audio = new Audio(url);
      audio.preload = "auto";
      audio.volume = 1.0;
      currentAudio = audio;
      audioUsesAnalyser = false;
      try {
        if (audioCtx && audioCtx.state === "running") {
          const src = audioCtx.createMediaElementSource(audio);
          analyser = audioCtx.createAnalyser();
          analyser.fftSize = 512;
          analyser.smoothingTimeConstant = 0.35;
          dataArray = new Uint8Array(analyser.fftSize);
          freqArray = new Uint8Array(analyser.frequencyBinCount);
          src.connect(analyser);
          analyser.connect(audioCtx.destination);
          audioUsesAnalyser = true;
        }
      } catch {}

      const finishChunkOrTurn = () => {
        if (isFinalInQueue) {
          stopSpeaking();
          return;
        }
        clearSpeakingWatchdog();
        try {
          audio.pause();
          audio.currentTime = 0;
        } catch {}
        if (currentAudio === audio) currentAudio = null;
        if (!activeAudioBlobUrl && url && url.startsWith("blob:")) {
          activeAudioBlobUrl = url;
        }
        revokeActiveBlobUrl();
        window.VaniLipSync?.stop();
        window.vaniAudioLevel = 0;
        setSpeakingActiveState(false);
        if (activeSpeechResolve === resolve) {
          activeSpeechResolve = null;
          try { resolve(); } catch {}
        }
      };

      let started = false;
      const startPlayback = () => {
        if (started || currentAudio !== audio || expectedEpoch !== speechEpoch) return;
        started = true;
        audio.play().catch((err) => {
          if (currentAudio !== audio || expectedEpoch !== speechEpoch) return;
          lastAudioEvent = `play_catch:${err?.name || ""}:${err?.message || ""}`;
          finishChunkOrTurn();
        });
      };

      audio.onplay = () => {
        if (currentAudio !== audio || expectedEpoch !== speechEpoch) return;
        lastAudioEvent = `onplay:dur=${audio.duration}`;
        isSpeechPaused = false;
        setVaniStatus("Speaking");
        updateSpeakControlUi("playing");
        window.VaniLipSync?.startUtterance(activeSpokenText);
        setSpeakingActiveState(true);
        armSpeakingWatchdog();
        requestAnimationFrame(pumpAnalyser);
      };
      audio.onpause = () => {
        if (currentAudio !== audio || expectedEpoch !== speechEpoch) return;
        if (!audio.ended) {
          lastAudioEvent = `onpause:t=${audio.currentTime}`;
          window.VaniLipSync?.stop();
          window.vaniAudioLevel = 0;
          setSpeakingActiveState(false);
        }
      };
      audio.onended = () => {
        if (currentAudio !== audio || expectedEpoch !== speechEpoch) return;
        lastAudioEvent = `onended:t=${audio.currentTime}`;
        finishChunkOrTurn();
      };
      audio.onerror = () => {
        if (currentAudio !== audio || expectedEpoch !== speechEpoch) return;
        lastAudioEvent = `onerror:code=${audio.error?.code || ""}`;
        finishChunkOrTurn();
      };

      if (audio.readyState >= 2) {
        startPlayback();
      } else {
        audio.addEventListener("canplay", startPlayback, { once: true });
        setTimeout(startPlayback, 80);
      }
    });
  }

  // -------------------------------------------------------------------------
  // Non-Blocking Text + File Attachment + Drag-and-Drop
  // -------------------------------------------------------------------------
  function normalizeClipboardImageFile(rawFile) {
    if (!rawFile) return null;
    const mime = String(rawFile.type || "image/png").toLowerCase();
    const mimeExtMap = {
      "image/png": ".png",
      "image/jpeg": ".jpg",
      "image/jpg": ".jpg",
      "image/webp": ".webp",
    };
    const defaultExt = mimeExtMap[mime] || ".png";
    const rawName = String(rawFile.name || "").trim();
    const hasValidExt = /\.(png|jpe?g|webp)$/i.test(rawName);
    const safeName = hasValidExt ? rawName : `pasted-image-${Date.now()}${defaultExt}`;
    if (hasValidExt && rawFile instanceof File) return rawFile;
    return new File([rawFile], safeName, { type: mime.startsWith("image/") ? mime : "image/png" });
  }

  function attachFileObject(file) {
    if (!file) return;
    const dotIdx = file.name.lastIndexOf(".");
    const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : "";
    if (!ALLOWED_UPLOAD_EXTS.has(ext)) {
      addChatBubble("Vani", `Unsupported file type '${ext || "unknown"}'. Allowed: .txt, .md, .js, .py, .html, .css, .json, .pdf, images.`, true);
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      addChatBubble("Vani", "Jaan, please choose a file smaller than 5 MB so everything stays fast and safe.", true);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const b64 = result.includes(",") ? result.split(",")[1] : "";
      attachedFile = { name: file.name, mime: file.type, dataBase64: b64 };
      attachChipName.textContent = `Attached: ${file.name}`;
      if (attachThumb) {
        if (String(file.type || "").toLowerCase().startsWith("image/") && result) {
          attachThumb.src = result;
          attachThumb.classList.remove("hidden");
        } else {
          attachThumb.src = "";
          attachThumb.classList.add("hidden");
        }
      }
      attachChip.classList.remove("hidden");
      entryMsg.focus();
    };
    reader.onerror = () => {
      addChatBubble("Vani", "Could not read that file, jaan. Please try another file.", true);
    };
    reader.readAsDataURL(file);
  }

  function clearAttachment() {
    attachedFile = null;
    filePicker.value = "";
    if (attachThumb) {
      attachThumb.src = "";
      attachThumb.classList.add("hidden");
    }
    attachChip.classList.add("hidden");
  }

  function executeCloudBrowserActions(actions = []) {
    const list = Array.isArray(actions) ? actions : [];
    list.forEach((act, idx) => {
      if (!act || act.type !== "open_url") return;
      const rawUrl = String(act.url || "").trim();
      if (!/^https?:\/\//i.test(rawUrl)) return;
      setTimeout(() => {
        try { window.open(rawUrl, "_blank", "noopener,noreferrer"); } catch {}
      }, idx * 220);
    });
  }

  function handleCloudStudyTimer(timer) {
    if (!timer || !timer.minutes) return;
    const ms = Math.max(1000, Math.min(180 * 60 * 1000, Number(timer.minutes) * 60 * 1000));
    const topic = String(timer.topic || "Focus Session").trim();
    setTimeout(() => {
      const doneMsg = `Focus timer complete! Great job finishing ${timer.minutes} minutes on "${topic}".`;
      addChatBubble("VANI", doneMsg, true);
      if (!isMuted) {
        playVoiceReply(doneMsg).catch(() => {});
      }
    }, ms);
  }

  function sendPrompt(overrideText = null) {
    if (isResponseBusy()) return;
    ensureAudioUnlocked();
    stopSpeaking();
    const rawText = overrideText !== null ? overrideText : entryMsg.value.trim();
    const att = attachedFile;
    if (!rawText && !att) return;

    const userText = rawText || `Please review this attached file: ${att.name}`;
    const turnMood = currentMood;
    if (overrideText === null) {
      entryMsg.value = "";
      clearAttachment();
    }

    const display = att ? `${userText}\n[Attached: ${att.name}]` : userText;
    addChatBubble("Vani's Sweetheart Simran", display, false, null, null, { mode: turnMood });

    const myTurnEpoch = responseEpoch;
    enqueueTurn(async () => {
      if (myTurnEpoch !== responseEpoch) {
        syncComposerState();
        return;
      }
      pushThinking(1);
      let thinkingReleased = false;
      const releaseThinking = () => {
        if (!thinkingReleased) {
          thinkingReleased = true;
          pushThinking(-1);
        }
      };
      try {
        const res = await authFetchWithTimeout("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: userText,
            mood: turnMood,
            attachment: att,
            speak: !isMuted,
          }),
        }, getWatchdogMs());
        const data = await res.json();
        releaseThinking();
        if (myTurnEpoch !== responseEpoch) return;
        const reply = data.reply || "I am right here with you, jaan.";
        addChatBubble("VANI", reply, true, null, null, { mode: turnMood });
        if (Array.isArray(data.actions) && data.actions.length) {
          executeCloudBrowserActions(data.actions);
        }
        if (data.timer) {
          handleCloudStudyTimer(data.timer);
        }
        if (!isMuted && turnMood === currentMood && myTurnEpoch === responseEpoch) {
          await playVoiceReply(
            reply,
            data.audioBase64 || null,
            data.audioMime || "audio/wav",
            data.audioFallback === true,
            Array.isArray(data.remainingSentences) ? data.remainingSentences : [],
            Array.isArray(data.remainingSentenceTones) ? data.remainingSentenceTones : []
          );
        } else {
          setVaniStatus(handsFreeActive ? "Listening" : "Online");
        }
      } catch (err) {
        releaseThinking();
        if (err?.userInterrupted || myTurnEpoch !== responseEpoch) {
          return;
        }
        const msg = isTimeoutOrAbortError(err)
          ? "Response took too long, jaan. Ready for your next message!"
          : `Something went wrong: ${err.message}`;
        addChatBubble("VANI", msg, true, null, null, { mode: turnMood });
        setVaniStatus(handsFreeActive ? "Listening" : "Online");
      } finally {
        releaseThinking();
        if (myTurnEpoch === responseEpoch && !isSpeakingState) {
          isVoicePlaybackActive = false;
        }
        syncComposerState();
      }
    });
  }

  btnUpload.addEventListener("click", () => {
    ensureAudioUnlocked();
    filePicker.value = "";
    filePicker.click();
  });
  btnRemoveAttach.addEventListener("click", clearAttachment);
  filePicker.addEventListener("change", () => {
    const file = filePicker.files?.[0];
    if (file) attachFileObject(file);
  });

  let dragDepth = 0;
  chatDropZone.addEventListener("dragenter", (e) => {
    e.preventDefault();
    dragDepth++;
    dropOverlay.classList.remove("hidden");
  });
  chatDropZone.addEventListener("dragover", (e) => e.preventDefault());
  chatDropZone.addEventListener("dragleave", (e) => {
    e.preventDefault();
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) dropOverlay.classList.add("hidden");
  });
  chatDropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    dropOverlay.classList.add("hidden");
    const file = e.dataTransfer?.files?.[0];
    if (file) attachFileObject(file);
  });

  function forceSendActiveVoice() {
    if (!handsFreeActive || micPausedByUser) return false;
    if (mediaRecorder && mediaRecorder.state === "recording") {
      mediaRecorder._markForceSend?.();
      mediaRecorder.stop();
      return true;
    }
    return false;
  }

  btnSend.addEventListener("click", () => {
    ensureAudioUnlocked();
    if (btnSend.dataset.mode === "stop" || isResponseBusy()) {
      stopAllResponseActivity({ focusInput: true });
      return;
    }
    if (entryMsg.value.trim() || attachedFile) {
      sendPrompt();
    } else {
      forceSendActiveVoice();
    }
  });
  entryMsg.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (isResponseBusy()) return;
      ensureAudioUnlocked();
      sendPrompt();
    }
  });
  entryMsg.addEventListener("paste", (e) => {
    const cd = e.clipboardData;
    if (!cd) return;

    let pastedImage = null;
    if (cd.items && cd.items.length > 0) {
      for (const item of cd.items) {
        if (item.kind === "file" && /^image\//i.test(String(item.type || ""))) {
          pastedImage = item.getAsFile?.() || null;
          if (pastedImage) break;
        }
      }
    }
    if (!pastedImage && cd.files && cd.files.length > 0) {
      for (const f of cd.files) {
        if (/^image\//i.test(String(f.type || ""))) {
          pastedImage = f;
          break;
        }
      }
    }

    if (pastedImage) {
      e.preventDefault();
      const normalized = normalizeClipboardImageFile(pastedImage);
      if (normalized) attachFileObject(normalized);
    }
  });
  btnStopSpeaking.addEventListener("click", pauseOrResumeSpeaking);

  // Top-Right Three-Dot Dropdown Menu (Quick Apps, Settings, Lock)
  function closeTopMenu() {
    if (topMenuPopover) topMenuPopover.classList.add("hidden");
    if (btnTopMenu) btnTopMenu.setAttribute("aria-expanded", "false");
  }

  function toggleTopMenu(forceOpen = null) {
    if (!topMenuPopover || !btnTopMenu) return;
    const isCurrentlyHidden = topMenuPopover.classList.contains("hidden");
    const nextOpen = forceOpen !== null ? Boolean(forceOpen) : isCurrentlyHidden;
    topMenuPopover.classList.toggle("hidden", !nextOpen);
    btnTopMenu.setAttribute("aria-expanded", nextOpen ? "true" : "false");
  }

  if (btnTopMenu) {
    btnTopMenu.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleTopMenu();
    });
  }
  if (topMenuPopover) {
    topMenuPopover.addEventListener("click", (e) => {
      if (e.target.closest?.("button")) {
        closeTopMenu();
      }
    });
  }
  document.addEventListener("pointerdown", (e) => {
    if (topMenuPopover && !topMenuPopover.classList.contains("hidden")) {
      if (!topMenuWrap?.contains(e.target)) {
        closeTopMenu();
      }
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && topMenuPopover && !topMenuPopover.classList.contains("hidden")) {
      closeTopMenu();
    }
  });

  // -------------------------------------------------------------------------
  // Header Controls & 4-Second Visible Mood Morph Choreography
  // -------------------------------------------------------------------------
  let isMoodMorphing = false;
  let moodMorphTimer = null;

  function launchMoodMorphAnimation(targetMood) {
    const rootEl = document.documentElement;
    const curtain = $("moodWaveCurtain");

    if (moodMorphTimer) {
      clearTimeout(moodMorphTimer);
      moodMorphTimer = null;
    }
    isMoodMorphing = true;
    btnMood.disabled = true;

    // 1. Activate @property 4000ms CSS color interpolation on root BEFORE switching mood
    rootEl.dataset.morphing = "true";
    void rootEl.offsetWidth;
    syncThemeAttributes();

    // 2. Expanding radial curtain centered cleanly on the Mood Switcher button
    if (curtain) {
      const rect = btnMood.getBoundingClientRect();
      const cx = Math.round(rect.left + rect.width / 2);
      const cy = Math.round(rect.top + rect.height / 2);
      curtain.style.left = `${cx}px`;
      curtain.style.top = `${cy}px`;
      curtain.classList.remove("hidden", "is-active", "wave-to-partner", "wave-to-study");
      curtain.classList.add(targetMood === "partner" ? "wave-to-partner" : "wave-to-study");
      void curtain.offsetWidth;
      curtain.classList.add("is-active");
    }

    moodMorphTimer = setTimeout(() => {
      moodMorphTimer = null;
      isMoodMorphing = false;
      btnMood.disabled = false;
      delete rootEl.dataset.morphing;
      if (curtain) curtain.classList.add("hidden");
    }, 4000);
  }

  btnMood.addEventListener("click", async () => {
    if (isMoodMorphing) return;
    stopSpeaking();
    const next = currentMood === "partner" ? "study" : "partner";
    currentMood = next;
    if (currentMood === "study") {
      btnMood.innerHTML = SVG_ICONS.book;
      btnMood.classList.remove("accent");
      setVaniStatus("Study Buddy");
    } else {
      btnMood.innerHTML = SVG_ICONS.heart;
      btnMood.classList.add("accent");
      setVaniStatus("Partner Mode");
    }
    renderChatForMode(currentMood, { scrollToLastUser: true });
    launchMoodMorphAnimation(currentMood);
    try {
      const res = await authFetch("/api/mood", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mood: next }),
      });
      const data = await res.json();
      if (data.mood && data.mood !== currentMood) {
        currentMood = data.mood;
        syncThemeAttributes();
        renderChatForMode(currentMood, { scrollToLastUser: true });
      }
    } catch {}
  });

  async function toggleVoiceOutput() {
    ensureAudioUnlocked();
    isMuted = !isMuted;
    if (isMuted) stopSpeaking();
    try {
      await authFetch("/api/voice-toggle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ muted: isMuted }),
      });
    } catch {}
    if (isMuted) {
      btnVoiceToggle.innerHTML = SVG_ICONS.volumeOff;
      btnVoiceToggle.classList.add("accent");
      renderCaptions(["Voice", "muted,", "Voice", "Off", "mode"], 4);
    } else {
      btnVoiceToggle.innerHTML = SVG_ICONS.volumeOn;
      btnVoiceToggle.classList.remove("accent");
      renderCaptions(["Voice", "active,", "ready", "to", "speak", "to", "you!"], 6);
    }
    updateVoicePill();
  }
  btnVoiceToggle.addEventListener("click", toggleVoiceOutput);
  pillVoice?.addEventListener("click", toggleVoiceOutput);

  // -------------------------------------------------------------------------
  // Calibrated Hands-Free Voice Engine
  // - 600ms Room-Noise Calibration + Adaptive Noise Floor Tracking
  // - Speech-Band Frequency Gate (300Hz-3200Hz) prevents fan/hum false triggers
  // - Consecutive Frame Onset Debounce + Peak Validation
  // - Natural Barge-In Support (speak clearly to interrupt Vani mid-sentence)
  // -------------------------------------------------------------------------
  function setDockState(state, title, sub, level = 0) {
    micPopup.setAttribute("data-voice-state", state);
    micPopupStatus.textContent = title;
    micPopupSub.textContent = sub;

    const bars = micWaveBars.querySelectorAll(".mic-bar");
    bars.forEach((bar, idx) => {
      if (state !== "recording" || level <= 0.025) {
        bar.style.height = "4px";
      } else {
        const wave = 0.5 + 0.5 * Math.sin(performance.now() * 0.014 + idx * 0.9);
        const h = Math.max(4, Math.min(22, Math.round(4 + level * 90 * wave)));
        bar.style.height = `${h}px`;
      }
    });
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const res = String(reader.result || "");
        resolve(res.includes(",") ? res.split(",")[1] : "");
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  function getSpeechBandEnergy() {
    if (!micAnalyser || !micFreqData) return 0;
    micAnalyser.getByteFrequencyData(micFreqData);
    // fftSize=512 @ 48kHz => ~93.75Hz/bin. Human voice formants occupy bins 3..34 (~280Hz..3200Hz).
    let sum = 0;
    const startBin = 3;
    const endBin = Math.min(34, micFreqData.length - 1);
    for (let i = startBin; i <= endBin; i++) sum += micFreqData[i];
    return sum / ((endBin - startBin + 1) * 255);
  }

  const MID_THOUGHT_END_RX =
    /(?:\b(?:um+|uh+|er+|ah+|hmm+|like|so|and|but|or|because|cause|since|though|although|if|when|while|that|which|matlab|toh|aur|lekin|ki|ya|phir|mtlb|actually|basically|wait)\s*(?:\.\.\.|,)?|[,\-—]|\.\.\.)$/i;

  function analyzeTranscriptTurnCompletion(rawInterim = "", { speechDurationMs = 0 } = {}) {
    const clean = String(rawInterim || "").trim();
    if (clean) {
      if (MID_THOUGHT_END_RX.test(clean)) {
        return { isMidThought: true, silenceHoldMs: 1450, reason: "mid-thought-filler" };
      }
      if (/[.?!]$/.test(clean) || clean.split(/\s+/).length >= 3) {
        return { isMidThought: false, silenceHoldMs: 420, reason: "complete-turn" };
      }
      return { isMidThought: true, silenceHoldMs: 1300, reason: "short-fragment-grace" };
    }
    if (speechDurationMs > 0 && speechDurationMs < 650) {
      return { isMidThought: true, silenceHoldMs: 1250, reason: "brief-burst-grace" };
    }
    return { isMidThought: false, silenceHoldMs: 440, reason: "complete-turn-acoustic" };
  }

  function triggerVoiceBargeIn({ immediateRestart = true } = {}) {
    const startedAt = performance.now();
    const snapshot = computeSpokenPrefixSnapshot();
    const hadActiveAudio = Boolean(isSpeakingState || isVoicePlaybackActive || currentAudio || speechSimActive);

    for (const ctrl of Array.from(activeSpeakAbortControllers)) {
      try {
        ctrl.abort(createUserStopError());
      } catch {}
    }
    activeSpeakAbortControllers.clear();

    window.vaniAvatar?.setAttentiveListening?.(false);
    stopSpeaking();

    if (hadActiveAudio && snapshot.spokenPrefix) {
      authFetch("/api/voice-interrupt", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          spokenPrefix: snapshot.spokenPrefix,
          fullReply: snapshot.fullReply,
          mood: currentMood,
        }),
        keepalive: true,
      }).catch(() => {});
    }

    lastBargeInMs = Math.round((performance.now() - startedAt) * 100) / 100;
    if (immediateRestart && handsFreeActive && !micPausedByUser && !isProcessingVoiceTurn) {
      setDockState("recording", "Listening to you...", "Go ahead, I am all ears", micLiveLevel);
      startUtteranceRecorder({ alreadySpeaking: true });
    }
    return { interrupted: hadActiveAudio, elapsedMs: lastBargeInMs, ...snapshot };
  }

  function processRecordedUtterance(blob, forceSend = false) {
    const minBytes = forceSend ? 400 : 2500;
    if (!handsFreeActive || !blob || blob.size < minBytes) {
      if (handsFreeActive && !currentAudio) startUtteranceRecorder();
      return;
    }

    clearListeningWatchdog();
    if (activeVoiceTurnAbortController) {
      try {
        activeVoiceTurnAbortController.abort(createAbortError("Superseded by newer voice turn"));
      } catch {}
      activeVoiceTurnAbortController = null;
    }

    const myVoiceSeq = ++voiceTurnSeq;
    const myVoiceAbort = new AbortController();
    activeVoiceTurnAbortController = myVoiceAbort;
    isProcessingVoiceTurn = true;
    armListeningWatchdog(myVoiceSeq);

    const turnMood = currentMood;
    interimSpeechText = "";
    window.vaniAvatar?.setAttentiveListening?.(false);
    setDockState("calibrating", "Processing voice...", "Checking clarity; you can still type below anytime");

    const myTurnEpoch = responseEpoch;
    enqueueTurn(async () => {
      if (myTurnEpoch !== responseEpoch || myVoiceSeq !== voiceTurnSeq || myVoiceAbort.signal.aborted) {
        syncComposerState();
        return;
      }
      pushThinking(1);
      let thinkingReleased = false;
      const releaseThinking = () => {
        if (!thinkingReleased) {
          thinkingReleased = true;
          pushThinking(-1);
        }
      };
      try {
        const b64 = await blobToBase64(blob);
        if (myVoiceSeq !== voiceTurnSeq || myVoiceAbort.signal.aborted) return;

        const voiceTimeoutMs = Math.max(getWatchdogMs(), 32000);
        const timer = setTimeout(() => {
          try {
            myVoiceAbort.abort(createAbortError("Voice link recovered"));
          } catch {}
        }, voiceTimeoutMs);

        let res;
        try {
          res = await authFetch("/api/voice-chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              audioBase64: b64,
              mood: turnMood,
              mimeType: blob.type || "audio/webm",
              speak: !isMuted,
            }),
            signal: myVoiceAbort.signal,
          });
        } finally {
          clearTimeout(timer);
        }

        const data = await res.json();
        releaseThinking();
        if (myTurnEpoch !== responseEpoch || myVoiceSeq !== voiceTurnSeq) return;

        if (data.silence || data.timedOut) {
          setDockState("listening", "Listening", "Speak anytime, jaan. I am right here.");
          setVaniStatus(handsFreeActive ? "Listening" : "Online");
          return;
        }
        if (data.heard) {
          addChatBubble("Vani's Sweetheart Simran", data.heard, false, null, null, { mode: turnMood });
        }
        const reply = data.reply || "I am right here with you, jaan.";
        addChatBubble("VANI", reply, true, null, null, { mode: turnMood });
        if (Array.isArray(data.actions) && data.actions.length) {
          executeCloudBrowserActions(data.actions);
        }
        if (data.timer) {
          handleCloudStudyTimer(data.timer);
        }

        if (!isMuted && turnMood === currentMood && myTurnEpoch === responseEpoch) {
          setDockState("speaking", "Vani is speaking", "Speak clearly anytime to interrupt, or just listen");
          await playVoiceReply(
            reply,
            data.audioBase64 || null,
            data.audioMime || "audio/wav",
            data.audioFallback === true,
            Array.isArray(data.remainingSentences) ? data.remainingSentences : [],
            Array.isArray(data.remainingSentenceTones) ? data.remainingSentenceTones : []
          );
        }
      } catch (err) {
        releaseThinking();
        if (err?.userInterrupted || myTurnEpoch !== responseEpoch || myVoiceSeq !== voiceTurnSeq) {
          return;
        }
        if (isTimeoutOrAbortError(err)) {
          // Recover silently in the status bar without spamming chat history
          setDockState("listening", "Voice link recovered", "Listening again cleanly...");
          setVaniStatus(handsFreeActive ? (micPausedByUser ? "Mic Paused" : "Listening") : "Online");
          return;
        }
        setDockState("listening", "Voice notice", String(err?.message || "Ready to listen again").slice(0, 72));
        setVaniStatus(handsFreeActive ? (micPausedByUser ? "Mic Paused" : "Listening") : "Online");
      } finally {
        releaseThinking();
        if (myVoiceSeq === voiceTurnSeq) {
          clearListeningWatchdog();
          if (activeVoiceTurnAbortController === myVoiceAbort) activeVoiceTurnAbortController = null;
          isProcessingVoiceTurn = false;
        }
        if (myTurnEpoch === responseEpoch && !isSpeakingState) {
          isVoicePlaybackActive = false;
        }
        syncComposerState();
        if (handsFreeActive && !micPausedByUser && myVoiceSeq === voiceTurnSeq) {
          setTimeout(() => {
            if (handsFreeActive && !micPausedByUser && !currentAudio && !isProcessingVoiceTurn) {
              setDockState("listening", "Listening", "Speak naturally. Background noise is filtered out.");
              startUtteranceRecorder();
            }
          }, 220);
        }
      }
    });
  }

  function bindSpeechRecognitionKeepAlive(rec) {
    recognitionRef = rec || null;
    if (!rec) return rec;
    if (recognitionRestartTimer) {
      clearTimeout(recognitionRestartTimer);
      recognitionRestartTimer = null;
    }
    rec.onstart = () => {
      recognitionRetryMs = 300;
    };
    rec.onresult = (ev) => {
      recognitionRetryMs = 300;
      try {
        const resList = ev?.results;
        if (resList && resList.length > 0) {
          const last = resList[resList.length - 1];
          const txt = last?.[0]?.transcript || "";
          if (txt.trim()) interimSpeechText = txt.trim();
        }
      } catch {}
    };
    rec.onerror = (ev) => {
      const code = String(ev?.error || "").toLowerCase();
      if (code === "not-allowed" || code === "service-not-allowed") return;
      if (code === "no-speech" || code === "network" || code === "audio-capture" || code === "aborted") {
        recognitionRetryMs = Math.min(800, Math.max(300, Math.round(recognitionRetryMs * 1.6)));
      }
    };
    rec.onend = () => {
      if (handsFreeActive && !micPausedByUser && recognitionRef === rec) {
        const delayMs = recognitionRetryMs;
        if (recognitionRestartTimer) clearTimeout(recognitionRestartTimer);
        recognitionRestartTimer = setTimeout(() => {
          recognitionRestartTimer = null;
          if (handsFreeActive && !micPausedByUser && recognitionRef === rec) {
            try { rec.start(); } catch {}
          }
        }, delayMs);
      }
    };
    return rec;
  }

  function maybeStartInterimSpeechRecognizer() {
    if (!handsFreeActive || micPausedByUser || recognitionRef) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    try {
      const rec = new SR();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = "en-IN";
      bindSpeechRecognitionKeepAlive(rec);
      rec.start();
    } catch {}
  }

  function stopInterimSpeechRecognizer() {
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

  function startUtteranceRecorder({ alreadySpeaking = false } = {}) {
    if (!handsFreeActive || micPausedByUser || !micStream || isProcessingVoiceTurn || currentAudio) return;
    if (mediaRecorder && mediaRecorder.state === "recording") {
      try { mediaRecorder.stop(); } catch {}
    }

    const mimeCandidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"];
    const chosenMime = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || "";

    recordedChunks = [];
    speechDetected = Boolean(alreadySpeaking);
    let onsetActiveMs = alreadySpeaking ? 220 : 0;
    let totalActiveSpeechMs = alreadySpeaking ? 220 : 0;
    consecutiveBargeFrames = 0;
    peakUtteranceRms = alreadySpeaking ? 0.08 : 0;
    speechStartedAt = alreadySpeaking ? performance.now() : 0;
    silenceStartedAt = 0;
    interimSpeechText = "";
    let lastVadTs = performance.now();
    let discardWithoutSend = false;
    let forceSendNow = false;
    const captureStartedAt = performance.now();

    mediaRecorder = chosenMime
      ? new MediaRecorder(micStream, { mimeType: chosenMime })
      : new MediaRecorder(micStream);

    mediaRecorder._markDiscard = () => { discardWithoutSend = true; };
    mediaRecorder._markForceSend = () => { forceSendNow = true; };

    mediaRecorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) recordedChunks.push(e.data);
    };
    const AUTO_SEND_VOICE_MS = 13000;

    mediaRecorder.onstop = () => {
      window.vaniAvatar?.setAttentiveListening?.(false);
      if (!handsFreeActive || discardWithoutSend) return;
      const validSpeech = forceSendNow || (
        speechDetected &&
        totalActiveSpeechMs >= 350 &&
        peakUtteranceRms >= Math.max(0.055, ambientFloor * 3.0)
      );
      if (!validSpeech) {
        startUtteranceRecorder();
        return;
      }
      const blob = new Blob(recordedChunks, { type: mediaRecorder.mimeType || "audio/webm" });
      processRecordedUtterance(blob, forceSendNow);
    };

    mediaRecorder.start(250);
    if (vadRafId) cancelAnimationFrame(vadRafId);

    const monitorMic = () => {
      if (!handsFreeActive) return;
      vadRafId = requestAnimationFrame(monitorMic);

      const now = performance.now();
      const dt = Math.min(80, Math.max(1, now - lastVadTs));
      lastVadTs = now;

      if (micPausedByUser) {
        window.vaniAvatar?.setAttentiveListening?.(false);
        setDockState("paused", "Microphone paused", "Click resume to continue speaking");
        return;
      }
      if (!micAnalyser || !micTimeData) return;

      micAnalyser.getByteTimeDomainData(micTimeData);
      let sum = 0;
      for (let i = 0; i < micTimeData.length; i++) {
        const v = (micTimeData[i] - 128) / 128;
        sum += v * v;
      }
      const rms = Math.sqrt(sum / micTimeData.length);
      micLiveLevel = rms;
      const vocalBand = getSpeechBandEnergy();

      // Phase 1: Initial 600ms Room-Noise Calibration
      if (now < calibratingUntil) {
        calibrationSamples.push(rms);
        setDockState("calibrating", "Calibrating room noise...", "Hold quiet briefly so background hum stays ignored");
        if (calibrationSamples.length > 0) {
          const sorted = [...calibrationSamples].sort((a, b) => a - b);
          const med = sorted[Math.floor(sorted.length * 0.5)] || 0.015;
          ambientFloor = Math.max(0.014, Math.min(0.065, med * 1.2));
        }
        return;
      }

      // Phase 2: Full-Duplex Natural Barge-In (<150ms interrupt when Simran speaks over Vani)
      if ((currentAudio || speechSimActive || isVoicePlaybackActive) && !isProcessingVoiceTurn) {
        const bargeRmsThresh = Math.max(0.068, ambientFloor * 3.6);
        if (rms > bargeRmsThresh && vocalBand > 0.135) {
          consecutiveBargeFrames += 1;
          if (consecutiveBargeFrames >= 3) {
            consecutiveBargeFrames = 0;
            triggerVoiceBargeIn({ immediateRestart: true });
          }
        } else {
          consecutiveBargeFrames = Math.max(0, consecutiveBargeFrames - 1);
        }
        return;
      }
      consecutiveBargeFrames = 0;

      if (isProcessingVoiceTurn) {
        return;
      }

      // Adaptive thresholds derived from calibrated ambient floor
      const startThreshold = Math.max(0.052, ambientFloor * 3.0);
      const continueThreshold = Math.max(0.032, ambientFloor * 2.0);
      const activeThreshold = speechDetected ? continueThreshold : startThreshold;
      const isHumanVoiceFrame = rms > activeThreshold && vocalBand > 0.105;

      if (!speechDetected && rms < startThreshold) {
        ambientFloor = Math.max(0.012, Math.min(0.065, ambientFloor * 0.985 + rms * 0.015));
      }

      if (isHumanVoiceFrame) {
        onsetActiveMs += dt;
        silenceStartedAt = 0;
        window.vaniAvatar?.setAttentiveListening?.(false);
        if (!speechDetected && onsetActiveMs >= 180) {
          speechDetected = true;
          speechStartedAt = now;
          totalActiveSpeechMs = onsetActiveMs;
          peakUtteranceRms = rms;
        } else if (speechDetected) {
          totalActiveSpeechMs += dt;
          peakUtteranceRms = Math.max(peakUtteranceRms, rms);
        }
        if (speechDetected) {
          const totalDurationMs = now - speechStartedAt;
          const secsLeft = Math.max(0, Math.ceil((AUTO_SEND_VOICE_MS - totalDurationMs) / 1000));
          setDockState(
            "recording",
            "Listening: Hearing you",
            `Auto-sends naturally on pause (${secsLeft}s max)`,
            rms
          );
          if (totalDurationMs >= AUTO_SEND_VOICE_MS) {
            if (mediaRecorder && mediaRecorder.state === "recording") {
              mediaRecorder.stop();
            }
          }
        }
      } else {
        onsetActiveMs = Math.max(0, onsetActiveMs - dt * 1.5);
        if (speechDetected) {
          if (!silenceStartedAt) silenceStartedAt = now;
          const silenceMs = now - silenceStartedAt;
          const totalDurationMs = now - speechStartedAt;
          const turnCue = analyzeTranscriptTurnCompletion(interimSpeechText, {
            speechDurationMs: totalActiveSpeechMs,
          });

          if (silenceMs >= turnCue.silenceHoldMs && totalActiveSpeechMs >= 350) {
            window.vaniAvatar?.setAttentiveListening?.(false);
            if (mediaRecorder && mediaRecorder.state === "recording") {
              mediaRecorder.stop();
            }
            return;
          }

          if (turnCue.isMidThought) {
            window.vaniAvatar?.setAttentiveListening?.(true);
            setDockState(
              "listening",
              "Listening... take your time",
              "Holding gently while you finish your thought",
              rms
            );
          } else {
            const secsLeft = Math.max(0, Math.ceil((AUTO_SEND_VOICE_MS - totalDurationMs) / 1000));
            setDockState(
              "recording",
              "Wrapping up your turn...",
              `Click Send anytime, or keep speaking (${secsLeft}s max)`,
              rms
            );
          }
          if (totalDurationMs >= AUTO_SEND_VOICE_MS) {
            if (mediaRecorder && mediaRecorder.state === "recording") {
              if (totalActiveSpeechMs >= 350) {
                mediaRecorder.stop();
              } else {
                mediaRecorder._markDiscard();
                mediaRecorder.stop();
                startUtteranceRecorder();
              }
            }
          }
        } else {
          window.vaniAvatar?.setAttentiveListening?.(false);
          setDockState("listening", "Listening", "Speak anytime cleanly. Background noise is filtered out.", 0);
          if (now - captureStartedAt > AUTO_SEND_VOICE_MS) {
            if (mediaRecorder && mediaRecorder.state === "recording") {
              mediaRecorder._markDiscard();
              mediaRecorder.stop();
              startUtteranceRecorder();
            }
          }
        }
      }
    };
    vadRafId = requestAnimationFrame(monitorMic);
  }

  function stopHandsFreeEngine() {
    handsFreeActive = false;
    micPausedByUser = false;
    voiceTurnSeq += 1;
    clearListeningWatchdog();
    if (activeVoiceTurnAbortController) {
      try { activeVoiceTurnAbortController.abort(createUserStopError()); } catch {}
      activeVoiceTurnAbortController = null;
    }
    stopInterimSpeechRecognizer();
    window.vaniAvatar?.setAttentiveListening?.(false);
    isProcessingVoiceTurn = false;
    micLiveLevel = 0;
    if (vadRafId) {
      cancelAnimationFrame(vadRafId);
      vadRafId = null;
    }
    if (mediaRecorder && mediaRecorder.state === "recording") {
      try {
        mediaRecorder._markDiscard?.();
        mediaRecorder.stop();
      } catch {}
    }
    mediaRecorder = null;
    if (micStream) {
      micStream.getTracks().forEach((t) => t.stop());
      micStream = null;
    }
    micAnalyser = null;
    micTimeData = null;
    micFreqData = null;

    micPopup.classList.add("hidden");
    btnHandsFree.classList.remove("mic-active-ring");
    btnMicPause.innerHTML = SVG_ICONS.pause;
    setVaniStatus("Online");
  }

  async function toggleHandsFree() {
    ensureAudioUnlocked();
    if (handsFreeActive) {
      stopHandsFreeEngine();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      addChatBubble("Vani", "Jaan, microphone recording is unavailable in this browser context.", true);
      return;
    }
    try {
      micStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
      if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        audioCtx = new AC();
      }
      if (audioCtx.state === "suspended") await audioCtx.resume();

      const micSource = audioCtx.createMediaStreamSource(micStream);
      micAnalyser = audioCtx.createAnalyser();
      micAnalyser.fftSize = 512;
      micAnalyser.smoothingTimeConstant = 0.65;
      micTimeData = new Uint8Array(micAnalyser.fftSize);
      micFreqData = new Uint8Array(micAnalyser.frequencyBinCount);
      micSource.connect(micAnalyser);

      handsFreeActive = true;
      micPausedByUser = false;
      calibrationSamples = [];
      calibratingUntil = performance.now() + 600;

      btnHandsFree.classList.add("mic-active-ring");
      btnMicPause.innerHTML = SVG_ICONS.pause;
      setVaniStatus("Live Voice");
      micPopup.classList.remove("hidden");
      setDockState("calibrating", "Calibrating room noise...", "Stay silent for half a second so background fan/hum is filtered");
      maybeStartInterimSpeechRecognizer();
      startUtteranceRecorder();
    } catch (err) {
      stopHandsFreeEngine();
      addChatBubble("Vani", `Please allow microphone permission so Live Voice can listen (${err.message}).`, true);
    }
  }

  btnHandsFree.addEventListener("click", toggleHandsFree);
  btnMicCancel.addEventListener("click", stopHandsFreeEngine);
  btnMicPause.addEventListener("click", () => {
    if (!handsFreeActive) return;
    micPausedByUser = !micPausedByUser;
    if (micPausedByUser) {
      btnMicPause.innerHTML = SVG_ICONS.play;
      btnMicPause.classList.add("accent");
      stopInterimSpeechRecognizer();
      window.vaniAvatar?.setAttentiveListening?.(false);
      if (mediaRecorder && mediaRecorder.state === "recording") {
        mediaRecorder._markDiscard?.();
        mediaRecorder.stop();
      }
      setDockState("paused", "Microphone paused", "Click resume to continue speaking");
      setVaniStatus("Mic Paused");
    } else {
      btnMicPause.innerHTML = SVG_ICONS.pause;
      btnMicPause.classList.remove("accent");
      setVaniStatus("Live Voice");
      setDockState("listening", "Listening", "Speak naturally. Background noise is filtered out.");
      maybeStartInterimSpeechRecognizer();
      startUtteranceRecorder();
    }
  });
  btnMicSendNow.addEventListener("click", () => {
    forceSendActiveVoice();
  });

  // -------------------------------------------------------------------------
  // Modals (Quick Apps + Settings & Warm Paragraph Memory Vault)
  // -------------------------------------------------------------------------
  function closeModal(id) {
    $(id)?.classList.add("hidden");
    if (id === "settingsModal") {
      lockMemorySection("", { notifyBackend: true });
    }
    syncThemeAttributes();
  }
  document.querySelectorAll("[data-close]").forEach((b) => {
    b.addEventListener("click", () => closeModal(b.dataset.close));
  });
  [quickAppsModal, settingsModal].forEach((m) => {
    m.addEventListener("click", (e) => {
      if (e.target === m) closeModal(m.id);
    });
  });

  async function syncQuickAppsRegistry() {
    try {
      const res = await authFetch("/api/quick-apps");
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data?.apps)) {
        data.apps.forEach((item) => {
          if (item?.id && item?.label && !QUICK_APP_STATUS_LABELS[item.id]) {
            QUICK_APP_STATUS_LABELS[item.id] = `Opening ${item.label}...`;
          }
          if (item?.id && item?.url && !WEB_QUICK_URLS[item.id]) {
            WEB_QUICK_URLS[item.id] = item.url;
          }
        });
      }
    } catch {}
  }

  btnQuickApps.addEventListener("click", () => {
    quickAppsModal.classList.remove("hidden");
    syncQuickAppsRegistry();
  });
  document.querySelectorAll(".pill-info-icon, .pill[data-tip]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      const key = el.dataset.tip;
      if (!key || !BUTTON_META[key]) return;
      activeTipKey = key;
      activeHoverTarget = el;
      hoverPillName.textContent = BUTTON_META[key].name;
      openInfoPopoverForActive();
    });
  });

  const WEB_QUICK_URLS = {
    nxtwave: "https://learning.ccbp.in/",
    youtube: "https://www.youtube.com",
    linkedin: "https://www.linkedin.com",
    instagram: "https://www.instagram.com",
    github: "https://github.com/simrankumarmalla",
    gmail: "https://mail.google.com",
    speedtest: "https://www.speedtest.net",
    spotify: "https://open.spotify.com",
    whatsapp: "https://web.whatsapp.com",
    calculator: "https://www.google.com/search?q=calculator",
    weather: "https://www.google.com/search?q=weather",
    chrome: "https://www.google.com",
    vscode: "https://vscode.dev",
    todo: "https://tasks.google.com",
    notepad: "https://keep.google.com",
  };
  const QUICK_APP_STATUS_LABELS = {
    nxtwave: "Opening NxtWave Learning Portal...",
    youtube: "Opening YouTube...",
    linkedin: "Opening LinkedIn in Chrome...",
    instagram: "Opening Instagram in Chrome...",
    github: "Opening GitHub in Chrome...",
    gmail: "Opening Gmail in Chrome...",
    speedtest: "Opening Speedtest in Chrome...",
    antigravity: "Opening Antigravity IDE...",
    chrome: "Opening Google Chrome...",
    edge: "Opening Microsoft Edge...",
    brave: "Opening Brave Browser...",
    terminal: "Opening Windows Terminal...",
    powershell: "Opening PowerShell...",
    camera: "Opening Camera...",
    explorer: "Opening File Explorer...",
    notepad: "Opening Notepad...",
    paint: "Opening Paint...",
    photos: "Opening Photos...",
    snippingtool: "Opening Snipping Tool...",
    settings: "Opening Windows Settings...",
    store: "Opening Microsoft Store...",
    todo: "Opening Microsoft To Do...",
    weather: "Opening Weather...",
    lenovovantage: "Opening Lenovo Vantage...",
    nahimic: "Opening Nahimic...",
    hillclimbracing: "Launching Hill Climb Racing...",
    calculator: "Opening Calculator...",
    spotify: "Opening Spotify...",
    whatsapp: "Opening WhatsApp...",
    vscode: "Opening VS Code...",
    all_quick_apps: "Launching all Quick Apps & websites...",
  };

  async function launchQuickApp(app) {
    if (!app) return;
    const normalizedKey = String(app).toLowerCase().trim();
    quickAppsModal.classList.add("hidden");
    console.info("[QuickApps] Triggering:", normalizedKey);
    setVaniStatus(QUICK_APP_STATUS_LABELS[normalizedKey] || `Opening ${normalizedKey}...`);

    if (!IS_LOCAL_HOST) {
      try {
        if (normalizedKey === "all_quick_apps") {
          const urls = Object.values(WEB_QUICK_URLS);
          urls.forEach((u, i) => {
            setTimeout(() => { try { window.open(u, "_blank", "noopener,noreferrer"); } catch {} }, i * 220);
          });
          addChatBubble("Vani", `Done! Opening all ${urls.length} Quick Apps websites for you.`, true);
        } else {
          const targetUrl = WEB_QUICK_URLS[normalizedKey] || `https://www.google.com/search?q=${encodeURIComponent(normalizedKey)}`;
          window.open(targetUrl, "_blank", "noopener,noreferrer");
          addChatBubble("Vani", `Done! Opened ${normalizedKey} for you.`, true);
        }
      } finally {
        setVaniStatus(handsFreeActive ? (micPausedByUser ? "Mic Paused" : "Listening") : "Online");
      }
      return;
    }

    try {
      const res = await authFetch("/api/quick-app", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ app: normalizedKey }),
      });
      const data = await res.json();
      if (!res.ok || data.ok === false) {
        console.error("[QuickApps] Backend launch error:", data);
        const fallbackUrl = data.launchUrl || WEB_QUICK_URLS[normalizedKey];
        if (fallbackUrl) {
          window.open(fallbackUrl, "_blank", "noopener,noreferrer");
        }
        addChatBubble("Vani", data.message || `Could not open ${normalizedKey}.`, true);
      } else {
        console.info("[QuickApps] Launched cleanly:", data);
        if (data.message) addChatBubble("Vani", data.message, true);
      }
    } catch (err) {
      console.error("[QuickApps] Network/fetch error:", err);
      const fallbackUrl = WEB_QUICK_URLS[normalizedKey];
      if (fallbackUrl) {
        window.open(fallbackUrl, "_blank", "noopener,noreferrer");
      }
      addChatBubble("Vani", `Could not reach backend to open ${normalizedKey}: ${err.message}`, true);
    } finally {
      setVaniStatus(handsFreeActive ? (micPausedByUser ? "Mic Paused" : "Listening") : "Online");
    }
  }

  document.querySelectorAll("[data-app]").forEach((btn) => {
    btn.addEventListener("click", () => launchQuickApp(btn.dataset.app));
    btn.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        launchQuickApp(btn.dataset.app);
      }
    });
  });

  if (btnOpenAllQuickApps) {
    btnOpenAllQuickApps.addEventListener("click", () => launchQuickApp("all_quick_apps"));
  }

  let memFaceStream = null;
  let memFaceScanCancelled = false;

  function stopMemoryFaceScan() {
    memFaceScanCancelled = true;
    if (memFaceStream) {
      memFaceStream.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
      memFaceStream = null;
    }
    const vid = $("memFaceVideo");
    if (vid) {
      try { vid.srcObject = null; } catch {}
    }
  }

  function setMemLockError(msg) {
    const errEl = $("memLockError");
    if (!errEl) return;
    if (!msg) {
      errEl.textContent = "";
      errEl.classList.add("hidden");
    } else {
      errEl.textContent = msg;
      errEl.classList.remove("hidden");
    }
  }

  function lockMemorySection(msg = "", { notifyBackend = true } = {}) {
    if (memUnlockTimer) {
      clearTimeout(memUnlockTimer);
      memUnlockTimer = null;
    }
    stopMemoryFaceScan();
    const prevToken = memorySessionToken;
    memorySessionToken = "";
    if (notifyBackend && prevToken && authSessionToken) {
      authFetch("/api/memories/lock", {
        method: "POST",
        headers: { "X-Vani-Memory-Token": prevToken },
      }).catch(() => {});
    }
    const lockCard = $("memoryLockCard");
    const unlockedWrap = $("memoryUnlockedContent");
    if (lockCard) lockCard.classList.remove("hidden");
    if (unlockedWrap) unlockedWrap.classList.add("hidden");
    if (memShortPara) memShortPara.textContent = "";
    if (memLongPara) memLongPara.textContent = "";
    if (savedNotesList) savedNotesList.innerHTML = "";
    if ($("memLockPassword")) $("memLockPassword").value = "";
    setMemLockError(msg || "");
    const memRingBox = $("memFaceRingBox");
    if (memRingBox) {
      memRingBox.classList.toggle("hidden", !latestAuthStatus.hasFaceId);
    }
    syncThemeAttributes();
  }

  let memUnlockTimer = null;
  function applyUnlockedMemoryToken(memToken, statusObj = null) {
    if (memUnlockTimer) {
      clearTimeout(memUnlockTimer);
      memUnlockTimer = null;
    }
    stopMemoryFaceScan();
    memorySessionToken = memToken;
    if (statusObj) latestAuthStatus = statusObj;
    setMemLockError("");
    const lockCard = $("memoryLockCard");
    const unlockedWrap = $("memoryUnlockedContent");
    const rootEl = document.documentElement;
    if (!lockCard || !unlockedWrap) return;

    rootEl.dataset.unlocking = "true";
    lockCard.classList.add("is-unlocking");
    // Immediately transition CSS state to unlocked mood theme while card dissolves over 850ms
    rootEl.dataset.locked = "false";
    rootEl.dataset.lockState = "unlocked";
    rootEl.dataset.theme = currentMood === "partner" ? "partner" : "study";

    memUnlockTimer = setTimeout(() => {
      memUnlockTimer = null;
      lockCard.classList.add("hidden");
      lockCard.classList.remove("is-unlocking");
      unlockedWrap.classList.remove("hidden");
      delete rootEl.dataset.unlocking;
      syncThemeAttributes();
      refreshMemoriesTab();
    }, 850);
  }

  async function startMemoryFaceScan() {
    return;
  }

  async function submitMemoryPasswordUnlock() {
    setMemLockError("");
    const inp = $("memLockPassword");
    const password = inp ? inp.value : "";
    if (!password) {
      setMemLockError("Please enter your password to unlock memories.");
      return;
    }
    const res = await authFetch("/api/memories/unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.ok || !data.memoryToken) {
      setMemLockError(data.error || "Incorrect password.");
      return;
    }
    if (inp) inp.value = "";
    applyUnlockedMemoryToken(data.memoryToken, data.status);
  }

  async function refreshMemoriesTab() {
    if (!memorySessionToken) {
      lockMemorySection("", { notifyBackend: false });
      return;
    }
    if (memShortPara) memShortPara.textContent = "Loading recent moments...";
    if (memLongPara) memLongPara.textContent = "Loading lifetime memories...";
    savedNotesList.textContent = "Loading memories...";
    try {
      const res = await memoryFetch("/api/memories");
      if (!res.ok) {
        lockMemorySection("Memory vault locked. Verify to view memories.", { notifyBackend: false });
        return;
      }
      const data = await res.json();
      memShortPara.textContent = data.shortParagraph || "No recent chats yet. Start chatting with Vani!";
      memLongPara.textContent = data.longParagraph || "No long-term memories saved yet.";

      savedNotesList.innerHTML = "";
      const notes = Array.isArray(data.notes) ? data.notes : [];
      if (notes.length === 0) {
        const empty = document.createElement("div");
        empty.className = "memory-paragraph";
        empty.textContent = "No memories saved yet. Add a note above for Vani to remember.";
        savedNotesList.appendChild(empty);
        return;
      }
      notes.forEach((n) => {
        const row = document.createElement("div");
        row.className = "note-row";
        const span = document.createElement("span");
        span.textContent = n.content;
        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "icon-btn mini-btn danger";
        delBtn.innerHTML = SVG_ICONS.trash;
        delBtn.dataset.tip = "forgetMemory";
        delBtn.setAttribute("aria-label", "Forget Note");
        delBtn.addEventListener("click", async () => {
          await memoryFetch(`/api/memories?id=${encodeURIComponent(n.id)}`, { method: "DELETE" });
          refreshMemoriesTab();
        });
        row.appendChild(span);
        row.appendChild(delBtn);
        savedNotesList.appendChild(row);
      });
    } catch {
      savedNotesList.textContent = "Could not load memories right now. Try again shortly.";
    }
  }

  if ($("btnExportMemoriesBackup")) {
    $("btnExportMemoriesBackup").addEventListener("click", async () => {
      const fb = $("memBackupFeedback");
      if (!memorySessionToken) {
        lockMemorySection("Please unlock memories before exporting backup.", { notifyBackend: false });
        return;
      }
      if (fb) fb.textContent = "Exporting backup...";
      try {
        const res = await memoryFetch("/api/memories/backup");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `vani-memory-backup-${new Date().toISOString().slice(0, 10)}.json`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        if (fb) fb.textContent = "Memory backup downloaded cleanly!";
      } catch (err) {
        if (fb) fb.textContent = `Could not export backup: ${err.message}`;
      }
    });
  }

  async function saveNewMemory() {
    if (!memorySessionToken) {
      lockMemorySection("Please unlock memories before adding a note.", { notifyBackend: false });
      return;
    }
    const content = entryNewMem.value.trim();
    if (!content) return;
    entryNewMem.value = "";
    await memoryFetch("/api/memories", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content }),
    });
    refreshMemoriesTab();
  }

  btnSaveMem.addEventListener("click", saveNewMemory);
  entryNewMem.addEventListener("keydown", (e) => {
    if (e.key === "Enter") saveNewMemory();
  });

  if ($("btnMemLockUnlock")) {
    $("btnMemLockUnlock").addEventListener("click", submitMemoryPasswordUnlock);
  }
  if ($("memLockPassword")) {
    $("memLockPassword").addEventListener("keydown", (e) => {
      if (e.key === "Enter") submitMemoryPasswordUnlock();
    });
  }
  if ($("btnMemFaceRetry")) {
    $("btnMemFaceRetry").addEventListener("click", () => startMemoryFaceScan());
  }
  if ($("btnLockMemory")) {
    $("btnLockMemory").addEventListener("click", () => {
      lockMemorySection("Memories locked cleanly.");
      if (latestAuthStatus.hasFaceId) startMemoryFaceScan();
    });
  }
  if ($("btnMemLockForgot")) {
    $("btnMemLockForgot").addEventListener("click", () => {
      stopMemoryFaceScan();
      closeModal("settingsModal");
      showLockScreen("recover");
    });
  }

  async function refreshSecurityTab() {
    const secRecoveryStatus = $("secRecoveryStatus");
    const secRecoveryCodeStatus = $("secRecoveryCodeStatus");
    const secQuestionInput = $("secQuestionInput");
    const secFaceStatus = $("secFaceStatus");
    const btnSecRemoveFace = $("btnSecRemoveFace");

    if (secRecoveryStatus) {
      secRecoveryStatus.textContent = latestAuthStatus.hasSecurityQuestion
        ? `Active Security Question: "${latestAuthStatus.securityQuestion}". Answer stored as a scrypt hash.`
        : "Not configured yet. Set a Security Question below as Recovery Way 1.";
    }
    if (secRecoveryCodeStatus) {
      secRecoveryCodeStatus.textContent =
        "Active: stored as a one-way scrypt hash (never plaintext). Single-use per password reset.";
    }
    if (secFaceStatus) {
      secFaceStatus.textContent = latestAuthStatus.hasFaceId
        ? `Face ID Active (enrolled ${latestAuthStatus.faceEnrolledAt ? new Date(latestAuthStatus.faceEnrolledAt).toLocaleDateString() : "locally"}). Vectors stored in %LOCALAPPDATA%\\VaniAI\\auth.json.`
        : "Face ID Not Enrolled: unlock uses local on-device biometric vectors only.";
    }
    if (btnSecRemoveFace) {
      btnSecRemoveFace.classList.toggle("hidden", !latestAuthStatus.hasFaceId);
    }
    if (secQuestionInput && latestAuthStatus.securityQuestion && !secQuestionInput.value) {
      secQuestionInput.value = latestAuthStatus.securityQuestion;
    }
  }

  function switchSettingsTab(tab) {
    const isMem = tab === "memories";
    const isSys = tab === "system";
    const isSec = tab === "security";
    tabBodyMemories.classList.toggle("hidden", !isMem);
    tabBodySystem.classList.toggle("hidden", !isSys);
    if (tabBodySecurity) tabBodySecurity.classList.toggle("hidden", !isSec);

    tabBtnMemories.classList.toggle("accent", isMem);
    tabBtnSystem.classList.toggle("accent", isSys);
    if (tabBtnSecurity) tabBtnSecurity.classList.toggle("accent", isSec);

    modalTabCaption.textContent = isMem
      ? "Personal Memories"
      : isSec
        ? "Password & Security"
        : "System & Controls";
    if (isMem) {
      refreshMemoriesTab();
    } else {
      stopMemoryFaceScan();
      if (isSec) refreshSecurityTab();
      else pollStatus();
    }
    syncThemeAttributes();
  }

  btnSettings.addEventListener("click", () => {
    settingsModal.classList.remove("hidden");
    switchSettingsTab("memories");
  });
  tabBtnMemories.addEventListener("click", () => switchSettingsTab("memories"));
  tabBtnSystem.addEventListener("click", () => switchSettingsTab("system"));
  if (tabBtnSecurity) {
    tabBtnSecurity.addEventListener("click", () => switchSettingsTab("security"));
  }

  // System & Controls Actions
  $("btnSysTestMic").addEventListener("click", async () => {
    sysFeedback.textContent = "Checking browser microphone permission...";
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      sysFeedback.textContent = "Microphone active and ready.";
    } catch (e) {
      sysFeedback.textContent = `Mic notice: ${e.message}`;
    }
  });

  $("btnSysTestVoice").addEventListener("click", async () => {
    ensureAudioUnlocked();
    sysFeedback.textContent = "Testing Vani's cloned voice...";
    const res = await authFetch("/api/quick-app", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ app: "test_voice" }),
    });
    const data = await res.json();
    sysFeedback.textContent = data.message;
    if (data.text) {
      await playVoiceReply(
        data.text,
        data.audioBase64 || null,
        data.audioMime || "audio/wav",
        data.audioFallback === true
      );
    }
  });

  $("btnSysFixSpotify").addEventListener("click", async () => {
    const res = await authFetch("/api/quick-app", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ app: "fix_spotify" }),
    });
    const data = await res.json();
    sysFeedback.textContent = data.message;
  });

  $("btnSysClearChat").addEventListener("click", async () => {
    modeChats[currentMood] = [];
    saveStoredModeChats();
    chatScroll.innerHTML = "";
    lastRenderedDateKey = null;
    const res = await authFetch("/api/quick-app", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ app: "clear_chat" }),
    });
    const data = await res.json();
    addChatBubble("VANI", data.message, true, null, null, { mode: currentMood });
    sysFeedback.textContent = "On-screen chat cleared.";
  });

  // -------------------------------------------------------------------------
  // Password & Security Settings Handlers
  // -------------------------------------------------------------------------
  function wireEyeToggle(btnId, inputId) {
    const btn = $(btnId);
    const inp = $(inputId);
    if (!btn || !inp) return;
    btn.innerHTML = SVG_ICONS.eye;
    btn.addEventListener("click", () => {
      const showing = inp.type === "text";
      inp.type = showing ? "password" : "text";
      btn.innerHTML = showing ? SVG_ICONS.eye : SVG_ICONS.eyeOff;
    });
  }
  wireEyeToggle("btnLockEye", "lockPasswordInput");
  wireEyeToggle("btnSetupEye", "setupPassInput");
  wireEyeToggle("btnRecoverEye", "recoverNewPassInput");
  wireEyeToggle("btnRecoverAnsEye", "recoverSecAnsInput");
  wireEyeToggle("btnSecAnswerEye", "secAnswerInput");
  wireEyeToggle("btnSecOldEye", "secOldPass");
  wireEyeToggle("btnSecNewEye", "secNewPass");
  wireEyeToggle("btnEnrollFaceEye", "enrollFacePassword");
  wireEyeToggle("btnMemLockEye", "memLockPassword");

  // -------------------------------------------------------------------------
  // Offline Local Face Recognition Loader & Controls
  // -------------------------------------------------------------------------
  let faceModelsLoadPromise = null;
  function ensureFaceApiModelsLoaded() {
    if (faceModelsLoadPromise) return faceModelsLoadPromise;
    faceModelsLoadPromise = (async () => {
      if (!window.faceapi) {
        throw new Error("Local face-api library failed to load");
      }
      await Promise.all([
        window.faceapi.nets.tinyFaceDetector.loadFromUri("/models"),
        window.faceapi.nets.faceLandmark68TinyNet.loadFromUri("/models"),
        window.faceapi.nets.faceRecognitionNet.loadFromUri("/models"),
      ]);
      return window.faceapi;
    })().catch((err) => {
      faceModelsLoadPromise = null;
      throw err;
    });
    return faceModelsLoadPromise;
  }

  let lockFaceStream = null;
  let lockFaceScanCancelled = false;
  let lockFaceScanRunning = false;

  function stopLockFaceScan() {
    lockFaceScanCancelled = true;
    lockFaceScanRunning = false;
    if (lockFaceStream) {
      lockFaceStream.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
      lockFaceStream = null;
    }
    const vid = $("lockFaceVideo");
    if (vid) {
      try { vid.srcObject = null; } catch {}
    }
  }

  async function startLockFaceScan() {
    return;
  }

  if ($("btnLockFaceRetry")) {
    $("btnLockFaceRetry").addEventListener("click", () => startLockFaceScan());
  }

  let enrollFaceStream = null;
  function stopEnrollCamera() {
    if (enrollFaceStream) {
      enrollFaceStream.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
      enrollFaceStream = null;
    }
    const vid = $("enrollFaceVideo");
    if (vid) {
      try { vid.srcObject = null; } catch {}
    }
  }

  function closeFaceEnrollModal() {
    stopEnrollCamera();
    const modal = $("faceEnrollModal");
    if (modal) modal.classList.add("hidden");
  }

  async function openFaceEnrollModal() {
    const modal = $("faceEnrollModal");
    const vid = $("enrollFaceVideo");
    const statusEl = $("enrollFaceStatus");
    const ringEl = $("enrollFaceRing");
    if (!modal || !vid) return;

    $("enrollFacePassword").value = "";
    if (ringEl) {
      ringEl.classList.remove("verified", "warning");
      ringEl.classList.add("scanning");
    }
    statusEl.textContent = "Confirm your password and look at the camera (captures 3 frames).";
    modal.classList.remove("hidden");

    try {
      enrollFaceStream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 480 }, height: { ideal: 360 }, facingMode: "user" },
        audio: false,
      });
      vid.srcObject = enrollFaceStream;
      await vid.play().catch(() => {});
    } catch (err) {
      statusEl.textContent = `Camera access issue: ${err.message}`;
      if (ringEl) {
        ringEl.classList.remove("scanning");
        ringEl.classList.add("warning");
      }
    }
  }

  if ($("btnSecEnrollFace")) {
    $("btnSecEnrollFace").addEventListener("click", () => openFaceEnrollModal());
  }
  if ($("btnCloseFaceEnrollModal")) {
    $("btnCloseFaceEnrollModal").addEventListener("click", closeFaceEnrollModal);
  }
  if ($("btnCancelFaceEnroll")) {
    $("btnCancelFaceEnroll").addEventListener("click", closeFaceEnrollModal);
  }

  if ($("btnStartFaceEnroll")) {
    $("btnStartFaceEnroll").addEventListener("click", async () => {
      const vid = $("enrollFaceVideo");
      const statusEl = $("enrollFaceStatus");
      const ringEl = $("enrollFaceRing");
      const currentPassword = $("enrollFacePassword").value;
      if (!currentPassword) {
        statusEl.textContent = "Please enter your Current Password below first.";
        return;
      }
      if (!enrollFaceStream) {
        statusEl.textContent = "Camera stream not ready. Please check camera permission.";
        return;
      }
      try {
        statusEl.textContent = "Loading local Face ID models...";
        const faceapi = await ensureFaceApiModelsLoaded();
        const opts = new faceapi.TinyFaceDetectorOptions({
          inputSize: 224,
          scoreThreshold: 0.45,
        });

        const frames = [];
        const startTime = Date.now();
        while (frames.length < 3 && Date.now() - startTime < 12000) {
          const det = await faceapi
            .detectSingleFace(vid, opts)
            .withFaceLandmarks(true)
            .withFaceDescriptor();
          if (det && det.descriptor && det.descriptor.length === 128) {
            frames.push(Array.from(det.descriptor));
            statusEl.textContent = `Captured frame ${frames.length}/3, hold still...`;
            await new Promise((r) => setTimeout(r, 250));
          } else {
            statusEl.textContent = "Center your face in the pink ring...";
            await new Promise((r) => setTimeout(r, 300));
          }
        }
        if (frames.length < 3) {
          statusEl.textContent = "Could not capture 3 clear face frames. Try brighter lighting.";
          return;
        }

        const averaged = new Array(128).fill(0);
        for (const f of frames) {
          for (let i = 0; i < 128; i++) averaged[i] += f[i];
        }
        for (let i = 0; i < 128; i++) averaged[i] /= frames.length;

        const res = await authFetch("/api/auth/face-enroll", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ currentPassword, descriptor: averaged }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          statusEl.textContent = data.error || "Could not save Face ID.";
          return;
        }

        stopEnrollCamera();
        latestAuthStatus = data.status || latestAuthStatus;
        if (ringEl) {
          ringEl.classList.remove("scanning", "warning");
          ringEl.classList.add("verified");
        }
        statusEl.textContent = "Face ID Enrolled & Saved Locally";
        secFeedback.textContent = "Face ID enrolled locally into %LOCALAPPDATA%\\VaniAI\\auth.json!";
        refreshSecurityTab();
        setTimeout(() => closeFaceEnrollModal(), 800);
      } catch (err) {
        statusEl.textContent = `Face enrollment error: ${err.message}`;
      }
    });
  }

  if ($("btnSecRemoveFace")) {
    $("btnSecRemoveFace").addEventListener("click", async () => {
      const res = await authFetch("/api/auth/face-enroll", { method: "DELETE" });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        secFeedback.textContent = data.error || "Could not remove Face ID.";
        return;
      }
      latestAuthStatus = data.status || latestAuthStatus;
      secFeedback.textContent = "Face ID disabled and deleted from auth.json.";
      refreshSecurityTab();
    });
  }

  const secFeedback = $("secFeedback");
  const secNewRecoveryDisplay = $("secNewRecoveryDisplay");

  if ($("btnSecChangePass")) {
    $("btnSecChangePass").addEventListener("click", async () => {
      const oldPassword = $("secOldPass").value;
      const newPassword = $("secNewPass").value;
      const confirmPassword = $("secConfirmPass").value;
      if (!oldPassword || !newPassword) {
        secFeedback.textContent = "Please enter your current and new password.";
        return;
      }
      if (newPassword !== confirmPassword) {
        secFeedback.textContent = "New password and confirmation do not match.";
        return;
      }
      const res = await authFetch("/api/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ oldPassword, newPassword }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        secFeedback.textContent = data.error || "Could not update password.";
        return;
      }
      latestAuthStatus = data.status || latestAuthStatus;
      $("secOldPass").value = "";
      $("secNewPass").value = "";
      $("secConfirmPass").value = "";
      secFeedback.textContent = "Password updated securely with salted scrypt hash!";
    });
  }

  if ($("btnSecRegenRecovery")) {
    $("btnSecRegenRecovery").addEventListener("click", async () => {
      const codeFb = $("secCodeFeedback");
      const currentPassword = $("secCurrentForCode")?.value || "";
      if (!currentPassword) {
        if (codeFb) codeFb.textContent = "Enter your Current Password above to generate a new Recovery Code.";
        secFeedback.textContent = "Enter your Current Password to regenerate Recovery Code.";
        return;
      }
      const res = await authFetch("/api/auth/regenerate-recovery", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (codeFb) codeFb.textContent = data.error || "Could not regenerate Recovery Code.";
        secFeedback.textContent = data.error || "Could not regenerate Recovery Code.";
        return;
      }
      latestAuthStatus = data.status || latestAuthStatus;
      if ($("secCurrentForCode")) $("secCurrentForCode").value = "";
      secNewRecoveryDisplay.textContent = `NEW RECOVERY CODE: ${data.recoveryCode}`;
      secNewRecoveryDisplay.classList.remove("hidden");
      if (codeFb) codeFb.textContent = "New 8-character Recovery Code generated! Save it somewhere safe.";
      secFeedback.textContent = "New 8-character Recovery Code generated! Save it somewhere safe.";
      refreshSecurityTab();
    });
  }

  if ($("btnSecSaveQA")) {
    $("btnSecSaveQA").addEventListener("click", async () => {
      const qaFb = $("secQAFeedback");
      const currentPassword = $("secCurrentForQA")?.value || "";
      const securityQuestion = $("secQuestionInput").value.trim();
      const securityAnswer = $("secAnswerInput").value;
      if (!currentPassword) {
        if (qaFb) qaFb.textContent = "Enter your Current Password below to save your Security Question.";
        secFeedback.textContent = "Enter your Current Password first to update Security Question.";
        return;
      }
      const res = await authFetch("/api/auth/security-question", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, securityQuestion, securityAnswer }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (qaFb) qaFb.textContent = data.error || "Could not save Security Question.";
        secFeedback.textContent = data.error || "Could not save Security Question.";
        return;
      }
      latestAuthStatus = data.status || latestAuthStatus;
      if ($("secCurrentForQA")) $("secCurrentForQA").value = "";
      $("secAnswerInput").value = "";
      if (qaFb) qaFb.textContent = `Saved! Security Question active: "${data.securityQuestion}".`;
      secFeedback.textContent = "Security Question updated and hashed securely!";
      refreshSecurityTab();
    });
  }

  async function performLockAndLogout() {
    lockMemorySection("", { notifyBackend: false });
    try {
      await authFetch("/api/auth/logout", { method: "POST" });
    } catch {}
    authSessionToken = "";
    memorySessionToken = "";
    isSessionUnlocked = false;
    closeModal("settingsModal");
    closeModal("quickAppsModal");
    showLockScreen("unlock", "Signed out cleanly. Sign in to continue.");
  }

  if ($("btnSecLockNow")) {
    $("btnSecLockNow").addEventListener("click", performLockAndLogout);
  }
  if ($("btnHeaderLock")) {
    $("btnHeaderLock").addEventListener("click", performLockAndLogout);
  }

  // -------------------------------------------------------------------------
  // Lock Screen Overlay (Unlock, First-Time Setup, 2 Offline Recovery Ways)
  // -------------------------------------------------------------------------
  const vaniLockOverlay = $("vaniLockOverlay");
  const lockSubtitle = $("lockSubtitle");
  const lockErrorMsg = $("lockErrorMsg");
  const lockUnlockView = $("lockUnlockView");
  const lockSetupView = $("lockSetupView");
  const lockRecoveryCreatedView = $("lockRecoveryCreatedView");
  const lockRecoverView = $("lockRecoverView");

  function syncThemeAttributes() {
    const rootEl = document.documentElement;
    const mood = currentMood === "partner" ? "partner" : "study";
    rootEl.dataset.mood = mood;
    rootEl.dataset.locked = "false";
    rootEl.dataset.lockState = "unlocked";
    rootEl.dataset.theme = mood;
    if (thinkingBar) {
      thinkingBar.dataset.indicator = mood === "partner" ? "heart" : "book";
    }
  }
  syncThemeAttributes();

  let lockTransitionTimer = null;
  function unlockOverlaySmooth() {
    if (lockTransitionTimer) {
      clearTimeout(lockTransitionTimer);
      lockTransitionTimer = null;
    }
    const rootEl = document.documentElement;
    rootEl.dataset.unlocking = "true";
    vaniLockOverlay.classList.remove("is-locking-enter");
    vaniLockOverlay.classList.add("is-unlocking");
    syncThemeAttributes();
    startUnlockedSession();

    lockTransitionTimer = setTimeout(() => {
      lockTransitionTimer = null;
      vaniLockOverlay.classList.add("hidden");
      vaniLockOverlay.classList.remove("is-unlocking");
      delete rootEl.dataset.unlocking;
      syncThemeAttributes();
    }, 850);
  }

  let selectedRecoverMethod = "code";
  function setRecoveryMethod(method = "code") {
    selectedRecoverMethod = ["question", "otp"].includes(method) ? method : "code";
    const isCode = selectedRecoverMethod === "code";
    const isQuestion = selectedRecoverMethod === "question";
    const isOtp = selectedRecoverMethod === "otp";
    const btnCode = $("btnRecoverMethodCode");
    const btnQ = $("btnRecoverMethodQuestion");
    const btnOtp = $("btnRecoverMethodOtp");
    const grpCode = $("recoverByCodeGroup");
    const grpQ = $("recoverByQuestionGroup");
    const grpOtp = $("recoverByOtpGroup");
    if (btnCode) btnCode.classList.toggle("active", isCode);
    if (btnQ) btnQ.classList.toggle("active", isQuestion);
    if (btnOtp) btnOtp.classList.toggle("active", isOtp);
    if (grpCode) grpCode.classList.toggle("hidden", !isCode);
    if (grpQ) grpQ.classList.toggle("hidden", !isQuestion);
    if (grpOtp) grpOtp.classList.toggle("hidden", !isOtp);
    setLockError("");
    if (isCode) {
      lockSubtitle.textContent = "Enter your 8-character Recovery Code to reset your password.";
      $("recoverCodeInput")?.focus();
    } else if (isQuestion) {
      lockSubtitle.textContent = "Answer your Security Question to reset your password.";
      if (latestAuthStatus.hasSecurityQuestion) {
        $("recoverSecAnsInput")?.focus();
      }
    } else {
      lockSubtitle.textContent = "Request a 6-digit code by email or SMS, then enter it to reset your password.";
      $("recoverOtpInput")?.focus();
    }
  }

  function setLockError(msg) {
    if (!msg) {
      lockErrorMsg.textContent = "";
      lockErrorMsg.classList.add("hidden");
    } else {
      lockErrorMsg.textContent = msg;
      lockErrorMsg.classList.remove("hidden");
    }
  }

  function showLockScreen(mode = "unlock", infoMsg = "") {
    stopLockFaceScan();
    if (lockTransitionTimer) {
      clearTimeout(lockTransitionTimer);
      lockTransitionTimer = null;
    }
    const wasHidden = vaniLockOverlay.classList.contains("hidden");
    vaniLockOverlay.classList.remove("hidden", "is-unlocking");
    if (wasHidden) {
      vaniLockOverlay.classList.add("is-locking-enter");
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          vaniLockOverlay.classList.remove("is-locking-enter");
        });
      });
    }
    setLockError(infoMsg || "");
    const lockTabsWrap = $("lockAuthTabsWrap");
    if (lockTabsWrap) {
      lockTabsWrap.classList.toggle("hidden", mode === "recover" || mode === "recovery_created");
    }
    $("lockTabSetup")?.classList.toggle("active", mode === "setup");
    $("lockTabUnlock")?.classList.toggle("active", mode === "unlock");
    $("lockTabSetup")?.setAttribute("aria-selected", String(mode === "setup"));
    $("lockTabUnlock")?.setAttribute("aria-selected", String(mode === "unlock"));
    lockUnlockView.classList.toggle("hidden", mode !== "unlock");
    lockSetupView.classList.toggle("hidden", mode !== "setup");
    lockRecoveryCreatedView.classList.toggle("hidden", mode !== "recovery_created");
    lockRecoverView.classList.toggle("hidden", mode !== "recover");

    const ringBox = $("lockFaceRingBox");
    if (ringBox) {
      ringBox.classList.toggle("hidden", !(mode === "unlock" && latestAuthStatus.hasFaceId));
    }

    if (mode === "setup") {
      $("setupSecQInput")?.classList.toggle("hidden", !IS_LOCAL_HOST);
      $("setupSecAInput")?.classList.toggle("hidden", !IS_LOCAL_HOST);
      lockSubtitle.textContent = "Your personal AI that remembers your goals, tone, and progress.";
      $("setupNameInput")?.focus();
    } else if (mode === "recover") {
      const methodRow = lockRecoverView?.querySelector(".recovery-method-row");
      methodRow?.classList.toggle("hidden", !IS_LOCAL_HOST);
      $("recoverOtpChannel")?.classList.toggle("hidden", !IS_LOCAL_HOST);
      $("recoverOtpEmailInput")?.classList.toggle("hidden", IS_LOCAL_HOST);
      if (!IS_LOCAL_HOST) {
        if ($("recoverOtpEmailInput") && $("lockEmailInput")?.value) {
          $("recoverOtpEmailInput").value = $("lockEmailInput").value.trim();
        }
        setRecoveryMethod("otp");
        lockSubtitle.textContent = "Enter your email to receive a 6-digit password reset code.";
      } else {
        const hasSQ = Boolean(latestAuthStatus.hasSecurityQuestion && latestAuthStatus.securityQuestion);
        const qHint = $("recoverQuestionMethodHint");
        const qLabel = $("recoverSecQuestionLabel");
        const ansInp = $("recoverSecAnsInput");
        if (qHint) qHint.textContent = hasSQ ? "Configured" : "Not set";
        if (qLabel) {
          qLabel.textContent = hasSQ
            ? `Security Question: ${latestAuthStatus.securityQuestion}`
            : "No Security Question is configured for this account. Switch to Recovery Code or set one in Settings after signing in.";
        }
        if (ansInp) {
          ansInp.disabled = !hasSQ;
        }
        setRecoveryMethod(hasSQ ? "question" : "code");
      }
    } else if (mode === "recovery_created") {
      lockSubtitle.textContent = "Password saved! Keep this one-time Recovery Code safe before continuing.";
    } else {
      lockSubtitle.textContent = "Sign in with your email and password to continue.";
      $("lockEmailInput")?.focus();
    }
    syncThemeAttributes();
  }

  async function autoFetchMemorySession(password) {
    if (!authSessionToken || !password) return;
    try {
      const r = await authFetch("/api/memories/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.memoryToken) memorySessionToken = d.memoryToken;
    } catch {}
  }

  async function submitUnlock() {
    stopLockFaceScan();
    setLockError("");
    const email = ($("lockEmailInput")?.value || "").trim().toLowerCase();
    const password = $("lockPasswordInput").value;
    if (!email) {
      setLockError("Please enter your email address.");
      return;
    }
    if (!password) {
      setLockError("Please enter your password.");
      return;
    }
    const btn = $("btnLockUnlock");
    const prevLabel = btn ? btn.textContent : "Sign In";
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Signing In...";
    }
    try {
      const res = await fetch(apiUrl("/api/auth/login"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: IS_LOCAL_HOST ? "same-origin" : "include",
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setLockError(data.error || `Sign In failed (HTTP ${res.status}).`);
        return;
      }
      $("lockPasswordInput").value = "";
      authSessionToken = data.token;
      latestAuthStatus = data.status || latestAuthStatus;
      isSessionUnlocked = true;
      if (IS_LOCAL_HOST) await autoFetchMemorySession(password);
      unlockOverlaySmooth();
    } catch (err) {
      setLockError(`Could not connect to Vani backend (${err.message || "Network error"}). Please try again in a moment.`);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = prevLabel;
      }
    }
  }

  async function submitFirstSetup() {
    setLockError("");
    const fullName = ($("setupNameInput")?.value || "").trim();
    const recoveryEmail = ($("setupEmailInput")?.value || "").trim().toLowerCase();
    const password = $("setupPassInput").value;
    const confirm = $("setupConfirmInput").value;
    if (!recoveryEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recoveryEmail)) {
      setLockError("Please enter a valid email address.");
      return;
    }
    const minLen = IS_LOCAL_HOST ? 8 : 6;
    if (password.length < minLen) {
      setLockError(`Password must be at least ${minLen} characters.`);
      return;
    }
    if (password !== confirm) {
      setLockError("Passwords do not match.");
      return;
    }
    const btn = $("btnLockSetup");
    const prevLabel = btn ? btn.textContent : "Create Account";
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Creating Account...";
    }
    try {
      const endpoint = IS_LOCAL_HOST ? "/api/auth/setup" : "/api/auth/signup";
      const payload = IS_LOCAL_HOST
        ? {
            password,
            recoveryEmail,
            securityQuestion: $("setupSecQInput").value.trim(),
            securityAnswer: $("setupSecAInput").value,
          }
        : {
            email: recoveryEmail,
            password,
            name: fullName || recoveryEmail.split("@")[0],
          };
      const res = await fetch(apiUrl(endpoint), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: IS_LOCAL_HOST ? "same-origin" : "include",
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setLockError(data.error || `Could not create account (HTTP ${res.status}).`);
        return;
      }
      authSessionToken = data.token;
      latestAuthStatus = data.status || latestAuthStatus;
      isSessionUnlocked = true;
      $("setupPassInput").value = "";
      $("setupConfirmInput").value = "";
      $("setupSecAInput").value = "";
      if (data.recoveryCode) {
        await autoFetchMemorySession(password);
        $("lockCreatedRecoveryCode").textContent = `RECOVERY CODE: ${data.recoveryCode}`;
        showLockScreen("recovery_created");
      } else {
        unlockOverlaySmooth();
      }
    } catch (err) {
      setLockError(`Could not connect to Vani backend (${err.message || "Network error"}). Please try again in a moment.`);
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = prevLabel;
      }
    }
  }

  async function submitRecoveryReset() {
    setLockError("");
    const newPassword = $("recoverNewPassInput").value;
    const confirm = $("recoverConfirmPassInput").value;
    if (!IS_LOCAL_HOST) {
      const email = ($("recoverOtpEmailInput")?.value || "").trim().toLowerCase();
      const otpCode = $("recoverOtpInput").value.trim();
      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        setLockError("Please enter a valid email address.");
        return;
      }
      if (!/^\d{6}$/.test(otpCode)) {
        setLockError("Enter the 6-digit verification code.");
        return;
      }
      if (newPassword.length < 6) {
        setLockError("New password must be at least 6 characters.");
        return;
      }
      if (newPassword !== confirm) {
        setLockError("New passwords do not match.");
        return;
      }
      try {
        const res = await fetch(apiUrl("/api/auth/reset-password"), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ email, code: otpCode, newPassword }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
          setLockError(data.error || "Could not reset password.");
          return;
        }
        $("recoverOtpInput").value = "";
        $("recoverNewPassInput").value = "";
        $("recoverConfirmPassInput").value = "";
        if ($("lockEmailInput")) $("lockEmailInput").value = email;
        showLockScreen("unlock");
        $("recoverOtpStatus").textContent = "";
        setLockError("");
        lockSubtitle.textContent = "Password updated! Sign in with your new password.";
      } catch (err) {
        setLockError(`Could not reach Vani backend: ${err.message}`);
      }
      return;
    }

    const useQuestion = selectedRecoverMethod === "question";
    const useOtp = selectedRecoverMethod === "otp";
    const recoveryCode = useQuestion ? "" : $("recoverCodeInput").value.trim();
    const securityAnswer = useQuestion ? $("recoverSecAnsInput").value : "";
    const otpCode = useOtp ? $("recoverOtpInput").value.trim() : "";
    if (useOtp) {
      if (!/^\d{6}$/.test(otpCode)) {
        setLockError("Enter the 6-digit verification code.");
        return;
      }
    } else if (useQuestion) {
      if (!latestAuthStatus.hasSecurityQuestion) {
        setLockError("No Security Question configured. Switch to Recovery Code.");
        return;
      }
      if (!securityAnswer.trim()) {
        setLockError("Enter your Security Answer.");
        return;
      }
    } else if (!recoveryCode) {
      setLockError("Enter your 8-character Recovery Code.");
      return;
    }
    if (newPassword !== confirm) {
      setLockError("New passwords do not match.");
      return;
    }
    const res = await fetch(useOtp ? "/api/auth/otp/verify" : "/api/auth/recover", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(useOtp
        ? { code: otpCode, newPassword }
        : { recoveryCode, securityAnswer, newPassword }),
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      setLockError(data.error || "Recovery verification failed.");
      return;
    }
    authSessionToken = data.token;
    latestAuthStatus = data.status || latestAuthStatus;
    isSessionUnlocked = true;
    $("recoverCodeInput").value = "";
    $("recoverSecAnsInput").value = "";
    $("recoverOtpInput").value = "";
    $("recoverNewPassInput").value = "";
    $("recoverConfirmPassInput").value = "";
    $("lockCreatedRecoveryCode").textContent = `NEW RECOVERY CODE: ${data.recoveryCode}`;
    showLockScreen("recovery_created");
  }

  let configuredLockGoogleClientId = "";

  async function handleLockGoogleCredential(response) {
    setLockError("");
    try {
      const res = await fetch(apiUrl("/api/auth/google"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: IS_LOCAL_HOST ? "same-origin" : "include",
        body: JSON.stringify({ credential: response?.credential || "" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setLockError(data.error || "Google Sign-In verification failed.");
        return;
      }
      authSessionToken = data.token;
      if (data.status) latestAuthStatus = data.status;
      isSessionUnlocked = true;
      unlockOverlaySmooth();
    } catch (err) {
      setLockError(`Could not reach Vani backend: ${err.message}`);
    }
  }

  async function initLockGoogleButton() {
    const googleSec = $("lockGoogleSection");
    const gsiWrap = $("lockGoogleBtnWrap");
    const fallbackBtn = $("btnLockGoogle");
    let clientId = String(window.VANI_GOOGLE_CLIENT_ID || "").trim();
    if (!clientId) {
      try {
        const cfgRes = await fetch(apiUrl("/api/auth/config"), {
          credentials: IS_LOCAL_HOST ? "same-origin" : "include",
        });
        if (cfgRes.ok) {
          const cfg = await cfgRes.json();
          clientId = String(cfg.googleClientId || "").trim();
        }
      } catch {}
    }
    configuredLockGoogleClientId = clientId;
    if (!clientId) {
      googleSec?.classList.add("hidden");
      return;
    }
    googleSec?.classList.remove("hidden");
    let checks = 0;
    const waitGsi = () => {
      if (window.google?.accounts?.id) {
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: handleLockGoogleCredential,
        });
        if (gsiWrap) {
          gsiWrap.innerHTML = "";
          window.google.accounts.id.renderButton(gsiWrap, {
            theme: "outline",
            size: "large",
            shape: "pill",
            text: "continue_with",
          });
          gsiWrap.classList.remove("hidden");
          fallbackBtn?.classList.add("hidden");
        }
      } else if (checks < 25) {
        checks += 1;
        setTimeout(waitGsi, 200);
      }
    };
    waitGsi();
  }

  $("lockTabSetup")?.addEventListener("click", () => showLockScreen("setup"));
  $("lockTabUnlock")?.addEventListener("click", () => showLockScreen("unlock"));
  $("btnLockGoogle")?.addEventListener("click", () => {
    setLockError("");
    if (configuredLockGoogleClientId && window.google?.accounts?.id) {
      try {
        window.google.accounts.id.prompt();
        return;
      } catch {}
    }
    setLockError("Google Sign-In is still initializing or blocked by a browser blocker. Use Email & Password below.");
  });
  ["lockEmailInput", "lockPasswordInput", "setupEmailInput", "setupPassInput", "setupConfirmInput"]
    .forEach((id) => {
      $(id)?.addEventListener("input", () => setLockError(""));
    });
  $("btnLockUnlock").addEventListener("click", submitUnlock);
  $("lockPasswordInput").addEventListener("keydown", (e) => {
    if (e.key === "Enter") submitUnlock();
  });
  $("btnLockForgot").addEventListener("click", () => showLockScreen("recover"));
  $("btnLockBack").addEventListener("click", () => showLockScreen("unlock"));
  $("btnLockSetup").addEventListener("click", submitFirstSetup);
  ["setupEmailInput", "setupPassInput", "setupConfirmInput", "setupSecAInput"].forEach((id) => {
    $(id)?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") submitFirstSetup();
    });
  });
  $("btnLockRecover").addEventListener("click", submitRecoveryReset);
  if ($("btnRequestRecoverOtp")) {
    $("btnRequestRecoverOtp").addEventListener("click", async () => {
      setLockError("");
      if (!IS_LOCAL_HOST) {
        const email = ($("recoverOtpEmailInput")?.value || "").trim().toLowerCase();
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          setLockError("Please enter a valid email address.");
          return;
        }
        try {
          const res = await fetch(apiUrl("/api/auth/forgot-password"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "include",
            body: JSON.stringify({ email }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok) {
            setLockError(data.error || "Could not send verification code.");
            return;
          }
          $("recoverOtpStatus").textContent =
            data.message || "If an account exists for that email, a 6-digit code was sent.";
          $("recoverOtpInput")?.focus();
        } catch (err) {
          setLockError(`Could not reach Vani backend: ${err.message}`);
        }
        return;
      }
      const channel = $("recoverOtpChannel").value;
      const res = await fetch("/api/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ channel }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setLockError(data.error || "Could not send a verification code.");
        return;
      }
      $("recoverOtpStatus").textContent =
        `A 6-digit code was sent to ${data.maskedTarget}. It expires in ${Math.ceil(data.expiresIn / 60)} minutes.`;
      $("recoverOtpInput").focus();
    });
  }
  if ($("btnRecoverMethodCode")) {
    $("btnRecoverMethodCode").addEventListener("click", () => setRecoveryMethod("code"));
  }
  if ($("btnRecoverMethodQuestion")) {
    $("btnRecoverMethodQuestion").addEventListener("click", () => setRecoveryMethod("question"));
  }
  if ($("btnRecoverMethodOtp")) {
    $("btnRecoverMethodOtp").addEventListener("click", () => setRecoveryMethod("otp"));
  }
  $("btnEnterAfterRecovery").addEventListener("click", () => {
    unlockOverlaySmooth();
  });

  // -------------------------------------------------------------------------
  // Global Keyboard Shortcuts (Ctrl+M, Ctrl+U, Esc)
  // -------------------------------------------------------------------------
  document.addEventListener("keydown", (e) => {
    if (!isSessionUnlocked) return;
    if (e.ctrlKey && e.key.toLowerCase() === "m") {
      e.preventDefault();
      toggleHandsFree();
    } else if (e.ctrlKey && e.key.toLowerCase() === "u") {
      e.preventDefault();
      ensureAudioUnlocked();
      filePicker.value = "";
      filePicker.click();
    } else if (e.key === "Escape") {
      closeTopMenu();
      closeTooltips();
      closeFaceEnrollModal();
      closeModal("quickAppsModal");
      closeModal("settingsModal");
      if (isResponseBusy()) {
        stopAllResponseActivity({ focusInput: false });
      } else {
        stopSpeaking();
      }
    }
  });

  // -------------------------------------------------------------------------
  // Background Status & True Live RTT Ping Polling (Warmup + 3-sample Avg / 10s)
  // -------------------------------------------------------------------------
  const AUTO_REFRESH_MS = 3500;
  const PING_INTERVAL_MS = 10000;
  let isPollingStatus = false;
  let pingTimerStarted = false;
  let pingWarmedUp = false;
  const pingSamples = [];
  let browserBatterySupported = false;
  let lastBatteryText = "AC";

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
      await fetch(apiUrl("/api/ping"), { cache: "no-store" });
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
      const res = await fetch(apiUrl("/api/ping"), { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const rtt = Math.max(1, Math.round(performance.now() - t0));
      pingSamples.push(rtt);
      if (pingSamples.length > 3) pingSamples.shift();
      const avg = Math.round(pingSamples.reduce((a, b) => a + b, 0) / pingSamples.length);
      applyPingUi(avg, true);
      lastSyncOk = true;
      if (syncInFlightCount === 0) renderSyncPill();
      return avg;
    } catch {
      applyPingUi(null, false);
      lastSyncOk = false;
      renderSyncPill("offline");
      return null;
    }
  }

  function applyBrowserBattery(bat) {
    if (!pillBattery || !bat || typeof bat.level !== "number") return;
    const pct = Math.max(0, Math.min(100, Math.round(bat.level * 100)));
    lastBatteryText = bat.charging ? (pct >= 99 ? "AC" : `⚡ ${pct}%`) : `${pct}%`;
    pillBattery.textContent = lastBatteryText;
    pillBattery.title = bat.charging ? `Charging (${pct}%)` : `On Battery (${pct}%)`;
  }

  if (navigator.getBattery) {
    navigator.getBattery().then((b) => {
      browserBatterySupported = true;
      const upd = () => applyBrowserBattery(b);
      upd();
      b.addEventListener("levelchange", upd);
      b.addEventListener("chargingchange", upd);
    }).catch(() => {
      browserBatterySupported = false;
    });
  }

  pillCloud?.addEventListener("click", () => {
    pollStatus({ force: true });
    measureLivePing();
  });
  window.addEventListener("online", () => {
    measureLivePing();
    pollStatus({ force: true });
  });
  window.addEventListener("offline", () => {
    applyPingUi(null, false);
    lastSyncOk = false;
    renderSyncPill("offline");
  });

  async function pollStatus({ force = false } = {}) {
    if (!isSessionUnlocked) return;
    if (!force && isPollingStatus) return;
    isPollingStatus = true;
    try {
      const res = await authFetch("/api/status");
      const data = await res.json();

      lastCloudConnected = Boolean(data.cloudConnected);
      lastSyncOk = res.ok;
      if (syncInFlightCount === 0) renderSyncPill();
      if (!browserBatterySupported && pillBattery) {
        const cleanBat = String(data.battery?.text || "AC").replace(/^🔌\s*/, "").replace(/^🔋\s*/, "").trim() || "AC";
        pillBattery.textContent = cleanBat;
      }

      const shownPing = pingSamples.length
        ? Math.round(pingSamples.reduce((a, b) => a + b, 0) / pingSamples.length)
        : (data.pingMs ?? "--");
      sysStatsCard.textContent =
        `Battery: ${data.battery?.detail || lastBatteryText}   |   Ping: ${shownPing} ms\n` +
        `Cloud Sync: ${data.cloudConnected ? "Connected" : "Local"}   |   Voice Engine: ${data.voiceEngine}\n` +
        `AI Engine: ${data.model}`;

      sysLogsBox.textContent =
        data.toolLogs && data.toolLogs.length > 0
          ? data.toolLogs.join("\n")
          : "No Windows app or web actions triggered yet in this session.";

      if (Array.isArray(data.timerAlerts)) {
        for (const al of data.timerAlerts) {
          const msg = `Sunona jaan, your ${al.minutes}-minute focus session on ${al.topic} is complete! Drink some water for me, meri jaan.`;
          addChatBubble("Vani", msg, true);
          playVoiceReply(msg);
        }
      }
    } catch {
      lastSyncOk = false;
      renderSyncPill("offline");
    } finally {
      isPollingStatus = false;
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && isSessionUnlocked) {
      measureLivePing();
      pollStatus();
    }
  });

  // Initial Load (Lock Gate First -> Unlocked Session Second)
  async function startUnlockedSession() {
    if (!isSessionUnlocked) return;
    updateVoicePill();
    if (!pingTimerStarted) {
      pingTimerStarted = true;
      await warmupPingOnce();
      measureLivePing();
      setInterval(() => {
        if (!document.hidden && isSessionUnlocked) {
          measureLivePing();
        }
      }, PING_INTERVAL_MS);
    }
    if (!hasInitialGreeting) {
      hasInitialGreeting = true;
      for (const m of ["study", "partner"]) {
        try {
          const res = await authFetch(`/api/history?mood=${m}`);
          const data = await res.json();
          if (Array.isArray(data.items) && data.items.length > 0 && modeChats[m].length === 0) {
            modeChats[m] = data.items.map((c) => ({
              role: c.role === "user" ? "user" : "assistant",
              sender: c.role === "user" ? "Vani's Sweetheart Simran" : "VANI",
              message: String(c.content || "").trim(),
              timeLabel: c.time || null,
              createdAt: c.createdAt || null,
              isVani: c.role !== "user",
            })).slice(-MAX_STORED_MODE_MESSAGES);
            saveStoredModeChats();
          }
        } catch {}
      }

      renderChatForMode(currentMood, { scrollToLastUser: modeChats[currentMood].length > 0 });
      if (modeChats[currentMood].length === 0) {
        const greeting = "Sunona Simran, meri jaan! I am right here with you. How are you feeling right now?";
        addChatBubble("VANI", greeting, true, null, null, { mode: currentMood });
        playVoiceReply(greeting);
      }
    }

    pollStatus();
    if (!pollTimerStarted) {
      pollTimerStarted = true;
      setInterval(() => {
        if (!document.hidden && isSessionUnlocked) {
          pollStatus();
        }
      }, AUTO_REFRESH_MS);
    }
  }

  // -------------------------------------------------------------------------
  // Mode Ambient Backgrounds (Partner Bright Heart Stars & Study Code Streams)
  // -------------------------------------------------------------------------
  const stageViewportEl = $("stageViewport");
  const ambientZoneLeft = $("ambientZoneLeft");
  const ambientZoneRight = $("ambientZoneRight");
  let lastAmbientGeometry = null;

  const LOVING_HEART_STAR_SVG =
    `<svg viewBox="0 0 28 24" aria-hidden="true">` +
    `<path class="star-heart-core" d="M14 21.8C13.6 21.5 2.4 14.8 2.4 8.2C2.4 4.6 5.2 2.2 8.6 2.2C10.9 2.2 12.9 3.4 14.0 5.1C15.1 3.4 17.1 2.2 19.4 2.2C22.8 2.2 25.6 4.6 25.6 8.2C25.6 14.8 14.4 21.5 14 21.8Z"/>` +
    `<circle class="star-heart-glint" cx="8.2" cy="6.8" r="1.35"/>` +
    `</svg>`;

  const STUDY_CODE_SNIPPETS = [
    ["def binary_search(arr, x):", "  lo, hi = 0, len(arr) - 1", "  while lo <= hi:", "    mid = (lo + hi) // 2", "    if arr[mid] == x: return mid"],
    ["const memo = new Map();", "function dp(i, mask) {", "  if (i === n) return 1;", "  const k = (i << 10) | mask;", "  return memo.get(k) ?? 0;", "}"],
    ["vector<int> topoSort(int n) {", "  queue<int> q;", "  for (int v : adj[u]) {", "    if (--indeg[v] == 0) q.push(v);", "  }", "}"],
    ["SELECT session_id, summary", "FROM public.conversations", "WHERE mood = 'study'", "ORDER BY created_at DESC", "LIMIT 8;"],
    ["async function solveGraph(g) {", "  const dist = Array(g.n).fill(1e9);", "  dist[0] = 0;", "  return dist;", "}"],
    ["class TreeNode {", "  constructor(val, l, r) {", "    this.val = val;", "    this.left = l; this.right = r;", "  }", "}"],
  ];

  function populateAmbientZone(zoneEl, seedOffset) {
    if (!zoneEl) return;
    zoneEl.innerHTML = "";

    const partnerField = document.createElement("div");
    partnerField.className = "partner-ambient-field";
    const starPositions = [
      { left: 10, top: 8, size: 15, dur: 2.8, delay: 0.1 },
      { left: 48, top: 15, size: 20, dur: 3.5, delay: 0.9 },
      { left: 76, top: 7, size: 13, dur: 2.4, delay: 1.4 },
      { left: 22, top: 29, size: 18, dur: 3.1, delay: 0.5 },
      { left: 64, top: 34, size: 14, dur: 2.9, delay: 1.8 },
      { left: 14, top: 48, size: 21, dur: 3.7, delay: 0.3 },
      { left: 52, top: 53, size: 15, dur: 2.6, delay: 1.2 },
      { left: 82, top: 46, size: 17, dur: 3.3, delay: 2.0 },
      { left: 28, top: 68, size: 14, dur: 2.7, delay: 0.7 },
      { left: 68, top: 74, size: 19, dur: 3.4, delay: 1.6 },
      { left: 16, top: 85, size: 16, dur: 3.0, delay: 0.4 },
      { left: 54, top: 88, size: 13, dur: 2.5, delay: 1.1 },
    ];
    for (let i = 0; i < starPositions.length; i++) {
      const sp = starPositions[i];
      const star = document.createElement("div");
      star.className = "loving-heart-star";
      star.style.left = `${(sp.left + seedOffset * 5) % 86}%`;
      star.style.top = `${sp.top}%`;
      star.style.width = `${sp.size}px`;
      star.style.height = `${Math.round(sp.size * 0.86)}px`;
      star.style.setProperty("--sparkle-dur", `${sp.dur}s`);
      star.style.setProperty("--sparkle-delay", `-${(sp.delay + seedOffset * 0.4).toFixed(2)}s`);
      star.innerHTML = LOVING_HEART_STAR_SVG;
      partnerField.appendChild(star);
    }

    const studyField = document.createElement("div");
    studyField.className = "study-ambient-field";
    for (let col = 0; col < 2; col++) {
      const colEl = document.createElement("div");
      colEl.className = "code-stream-col";
      const track = document.createElement("div");
      track.className = "code-stream-track";
      track.style.setProperty("--stream-dur", `${16 + col * 4 + seedOffset * 2}s`);
      track.style.setProperty("--stream-delay", `-${col * 3 + seedOffset * 1.5}s`);

      const lines = [];
      for (let blockIdx = 0; blockIdx < 3; blockIdx++) {
        const snippet = STUDY_CODE_SNIPPETS[(col + blockIdx + seedOffset) % STUDY_CODE_SNIPPETS.length];
        for (const ln of snippet) lines.push(ln);
        lines.push("");
      }
      // Duplicate block seamlessly for continuous bottom-to-top scroll
      const fullLines = [...lines, ...lines];
      for (const ln of fullLines) {
        const div = document.createElement("div");
        if (!ln) {
          div.innerHTML = "&nbsp;";
        } else {
          if (/^(def |const |function |vector|SELECT |async |class )/.test(ln)) {
            div.className = "code-accent";
          }
          div.textContent = ln;
        }
        track.appendChild(div);
      }
      colEl.appendChild(track);
      studyField.appendChild(colEl);
    }

    zoneEl.appendChild(partnerField);
    zoneEl.appendChild(studyField);
  }

  function updateAmbientExclusionZones() {
    if (!stageViewportEl || !ambientZoneLeft || !ambientZoneRight) return;
    const stageRect = stageViewportEl.getBoundingClientRect();
    const W = stageRect.width;
    const H = stageRect.height;
    if (W <= 0 || H <= 0) return;

    // Exact portrait framing formula matching avatar.js (cardRatio 2048/2201)
    const pH = Math.max(100, H * 0.89);
    const pW = Math.max(95, Math.min(W * 0.86, pH * (2048 / 2201)));
    const portraitLeft = Math.max(0, (W - pW) / 2);
    const portraitRight = Math.min(W, (W + pW) / 2);

    const headerEl = document.querySelector(".top-header");
    const headerRect = headerEl ? headerEl.getBoundingClientRect() : null;
    const headerBottomOffset = headerRect ? Math.max(0, headerRect.bottom - stageRect.top) : 0;
    const safeTop = Math.max(8, Math.round(headerBottomOffset + 8));

    const rightPanelEl = $("chatDropZone");
    const rightRect = rightPanelEl ? rightPanelEl.getBoundingClientRect() : null;
    const visibleStageRight = rightRect && rightRect.left > stageRect.left && rightRect.left < stageRect.right
      ? rightRect.left - stageRect.left
      : W;

    const padX = 18;
    const leftW = Math.max(0, Math.floor(portraitLeft - padX - 8));
    const rightStart = Math.ceil(portraitRight + padX);
    const rightW = Math.max(0, Math.floor(visibleStageRight - rightStart - 8));

    ambientZoneLeft.style.left = "6px";
    ambientZoneLeft.style.top = `${safeTop}px`;
    ambientZoneLeft.style.bottom = "8px";
    ambientZoneLeft.style.width = `${leftW}px`;
    ambientZoneLeft.classList.toggle("hidden", leftW < 34);

    ambientZoneRight.style.left = `${rightStart}px`;
    ambientZoneRight.style.top = `${safeTop}px`;
    ambientZoneRight.style.bottom = "8px";
    ambientZoneRight.style.width = `${rightW}px`;
    ambientZoneRight.classList.toggle("hidden", rightW < 34);

    lastAmbientGeometry = {
      stageRect: { left: stageRect.left, top: stageRect.top, width: W, height: H },
      portraitBox: {
        left: stageRect.left + portraitLeft,
        right: stageRect.left + portraitRight,
        top: stageRect.top + (H - pH) / 2,
        bottom: stageRect.top + (H + pH) / 2,
      },
      leftWingWidth: leftW,
      rightWingWidth: rightW,
      safeTop,
    };
  }

  function initAmbientBackgrounds() {
    populateAmbientZone(ambientZoneLeft, 0);
    populateAmbientZone(ambientZoneRight, 1);
    updateAmbientExclusionZones();
    if (stageViewportEl && typeof ResizeObserver !== "undefined") {
      new ResizeObserver(updateAmbientExclusionZones).observe(stageViewportEl);
    }
    window.addEventListener("resize", updateAmbientExclusionZones);
  }
  initAmbientBackgrounds();

  window.VaniDebug = {
    getState() {
      return {
        mood: currentMood,
        thinkingCount,
        isThinking: thinkingCount > 0,
        isSpeaking: Boolean(isSpeakingState || (currentAudio && !currentAudio.paused && !currentAudio.ended) || speechSimActive),
        isSpeakingState,
        isVoicePlaybackActive,
        isSpeechPaused,
        pausedAudioTime,
        pausedSpeechMode,
        isListening: handsFreeActive,
        isBusy: isResponseBusy(),
        inputDisabled: Boolean(entryMsg?.disabled),
        draftValue: entryMsg?.value || "",
        sendButtonMode: btnSend?.dataset?.mode || "send",
        sendButtonLabel: btnSend?.getAttribute("aria-label") || "",
        heartIsSpeaking: Boolean(threeHeartBgEl?.classList?.contains("is-speaking")),
        studyCount: modeChats.study.length,
        partnerCount: modeChats.partner.length,
        blobRevokeCount,
        lastAudioEvent,
      };
    },
    getAmbientGeometry() {
      updateAmbientExclusionZones();
      return lastAmbientGeometry;
    },
    getAttachedFile() {
      return attachedFile;
    },
    pushThinking,
    scrollChatToBottom,
    setSpeakingActiveState,
    stopAllResponseActivity,
    syncComposerState,
    playVoiceReply,
    pauseOrResumeSpeaking,
    stopSpeaking,
    bindSpeechRecognitionKeepAlive,
    analyzeTranscriptTurnCompletion,
    computeSpokenPrefixSnapshot,
    triggerVoiceBargeIn,
    processRecordedUtterance,
    getVoiceStats() {
      return {
        voiceTurnSeq,
        lastBargeInMs,
        recognitionRetryMs,
        interimSpeechText,
        isProcessingVoiceTurn,
      };
    },
    setInterimTranscriptForTest(txt) {
      interimSpeechText = String(txt || "");
    },
    setHandsFreeForTest(val) {
      handsFreeActive = Boolean(val);
      micPausedByUser = false;
    },
  };

  async function init() {
    initLockGoogleButton();
    if (!IS_LOCAL_HOST) {
      try {
        const meRes = await fetch(apiUrl("/api/auth/me"), { credentials: "include" });
        if (meRes.ok) {
          const meData = await meRes.json().catch(() => ({}));
          if (meData?.user) {
            isSessionUnlocked = true;
            unlockOverlaySmooth();
            return;
          }
        }
      } catch {}
      showLockScreen("setup");
      return;
    }
    try {
      const res = await fetch(apiUrl("/api/auth/status"));
      const data = await res.json();
      latestAuthStatus = data || latestAuthStatus;
      if (!data.configured) {
        showLockScreen("setup");
      } else {
        showLockScreen(
          "setup",
          data.lockedOut ? `Too many attempts. Locked for ${data.retryAfterSeconds}s.` : ""
        );
      }
    } catch {
      showLockScreen("setup");
    }
  }

  init();
})();
