const { execFile, spawn } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { promisify } = require("util");
const memory = require("./memory");

const execFileAsync = promisify(execFile);

const ALLOWED_URL_HOSTS = new Set([
  "learning.ccbp.in",
  "www.youtube.com",
  "youtube.com",
  "open.spotify.com",
  "web.whatsapp.com",
  "www.google.com",
  "github.com",
  "mail.google.com",
  "www.speedtest.net",
  "speedtest.net",
  "www.linkedin.com",
  "linkedin.com",
  "www.instagram.com",
  "instagram.com",
]);

const ALLOWED_PROTOCOLS = new Set([
  "spotify:",
  "whatsapp:",
  "vscode://",
  "microsoft-edge:",
  "microsoft.windows.camera:",
  "ms-photos:",
  "ms-screenclip:",
  "ms-settings:",
  "ms-windows-store:",
  "ms-to-do:",
  "bingweather:",
]);

const ALLOWED_STORE_AUMIDS = new Set([
  "electron.app.Antigravity",
  "Google.AntigravityIDE",
  "Brave.I4DX4R634UCW5QV5HJ6H7S6TFY",
  "Microsoft.WindowsCamera_8wekyb3d8bbwe!App",
  "Chrome",
  "MSEdge",
  "FINGERSOFT.HILLCLIMBRACING_r6rtpscs7gwyg!App",
  "E046963F.LenovoCompanion_k1h2ywk1493x8!App",
  "Microsoft.WindowsStore_8wekyb3d8bbwe!App",
  "Microsoft.Todos_8wekyb3d8bbwe!App",
  "A-Volute.Nahimic_w2gh52qy24etm!App",
  "A-Volute.NahimicCompanion.nahimic",
  "Microsoft.OneDrive.Photos_8wekyb3d8bbwe!OneDrive.App",
  "Microsoft.Windows.Photos_8wekyb3d8bbwe!App",
  "Microsoft.ScreenSketch_8wekyb3d8bbwe!App",
  "Microsoft.WindowsTerminal_8wekyb3d8bbwe!App",
  "Microsoft.BingWeather_8wekyb3d8bbwe!App",
]);

const ALLOWED_STORE_PATTERNS = new Set([
  "*Spotify*",
  "WhatsApp*",
  "*Chrome*",
  "*Visual Studio Code*",
  "*Antigravity*",
  "*Brave*",
  "*Windows Terminal*",
  "*Camera*",
  "*Photos*",
  "*Snipping Tool*",
  "*Microsoft Store*",
  "*To Do*",
  "*Weather*",
  "*Hill Climb Racing*",
  "*Nahimic*",
  "*Lenovo Vantage*",
]);

const _toolLog = [];

const QUICK_APPS = [
  // Portals & Google Chrome Sites
  { id: "nxtwave", label: "NxtWave", group: "Portals & Google Chrome Sites", kind: "web", url: "https://learning.ccbp.in/" },
  { id: "youtube", label: "YouTube", group: "Portals & Google Chrome Sites", kind: "web", url: "https://www.youtube.com" },
  { id: "linkedin", label: "LinkedIn", group: "Portals & Google Chrome Sites", kind: "web", url: "https://www.linkedin.com" },
  { id: "instagram", label: "Instagram", group: "Portals & Google Chrome Sites", kind: "web", url: "https://www.instagram.com" },
  { id: "github", label: "GitHub", group: "Portals & Google Chrome Sites", kind: "web", url: "https://github.com/simrankumarmalla" },
  { id: "gmail", label: "Gmail", group: "Portals & Google Chrome Sites", kind: "web", url: "https://mail.google.com" },
  { id: "speedtest", label: "Speedtest", group: "Portals & Google Chrome Sites", kind: "web", url: "https://www.speedtest.net" },
  { id: "spotify", label: "Spotify", group: "Portals & Google Chrome Sites", kind: "app" },
  { id: "whatsapp", label: "WhatsApp", group: "Portals & Google Chrome Sites", kind: "app" },
  // Browsers & Developer Terminals
  { id: "antigravity", label: "Antigravity IDE", group: "Browsers & Developer Terminals", kind: "app" },
  { id: "vscode", label: "VS Code", group: "Browsers & Developer Terminals", kind: "app" },
  { id: "chrome", label: "Google Chrome", group: "Browsers & Developer Terminals", kind: "app" },
  { id: "edge", label: "Microsoft Edge", group: "Browsers & Developer Terminals", kind: "app" },
  { id: "brave", label: "Brave Browser", group: "Browsers & Developer Terminals", kind: "app" },
  { id: "terminal", label: "Windows Terminal", group: "Browsers & Developer Terminals", kind: "app" },
  { id: "powershell", label: "PowerShell", group: "Browsers & Developer Terminals", kind: "app" },
  // Windows 11 Utilities & Store Apps
  { id: "calculator", label: "Calculator", group: "Windows 11 Utilities & Store Apps", kind: "app" },
  { id: "camera", label: "Camera", group: "Windows 11 Utilities & Store Apps", kind: "app" },
  { id: "explorer", label: "File Explorer", group: "Windows 11 Utilities & Store Apps", kind: "app" },
  { id: "notepad", label: "Notepad", group: "Windows 11 Utilities & Store Apps", kind: "app" },
  { id: "paint", label: "Paint", group: "Windows 11 Utilities & Store Apps", kind: "app" },
  { id: "photos", label: "Photos", group: "Windows 11 Utilities & Store Apps", kind: "app" },
  { id: "snippingtool", label: "Snipping Tool", group: "Windows 11 Utilities & Store Apps", kind: "app" },
  { id: "settings", label: "Windows Settings", group: "Windows 11 Utilities & Store Apps", kind: "app" },
  { id: "store", label: "Microsoft Store", group: "Windows 11 Utilities & Store Apps", kind: "app" },
  { id: "todo", label: "Microsoft To Do", group: "Windows 11 Utilities & Store Apps", kind: "app" },
  { id: "weather", label: "Weather", group: "Windows 11 Utilities & Store Apps", kind: "app" },
  // Lenovo LOQ Utilities & Games
  { id: "lenovovantage", label: "Lenovo Vantage", group: "Lenovo LOQ Utilities & Games", kind: "app" },
  { id: "nahimic", label: "Nahimic", group: "Lenovo LOQ Utilities & Games", kind: "app" },
  { id: "hillclimbracing", label: "Hill Climb Racing", group: "Lenovo LOQ Utilities & Games", kind: "app" },
];
const _pendingTimerAlerts = [];
let _activeTimerInfo = null;
let _activeTimeoutHandle = null;

function recordToolLog(entry) {
  console.log(entry);
  const ts = new Date().toLocaleTimeString("en-GB", { hour12: false });
  _toolLog.unshift(`[${ts}] ${entry}`);
  if (_toolLog.length > 40) _toolLog.length = 40;
}

function getRecentToolLogs() {
  return [..._toolLog];
}

function popPendingTimerAlerts() {
  return _pendingTimerAlerts.splice(0, _pendingTimerAlerts.length);
}

function getActiveTimerStatus() {
  if (!_activeTimerInfo) return null;
  const remaining = Math.max(0, Math.round((_activeTimerInfo.endTime - Date.now()) / 1000));
  if (remaining <= 0) return null;
  return { topic: _activeTimerInfo.topic, remaining_seconds: remaining };
}

function validateAllowedHttpsUrl(rawUrl) {
  let targetUrl = String(rawUrl || "").trim();
  if (!targetUrl) {
    return { ok: false, url: "", error: "Empty URL" };
  }
  if (!/^https?:\/\//i.test(targetUrl)) {
    targetUrl = `https://${targetUrl}`;
  }
  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return { ok: false, url: "", error: "Invalid URL format" };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, url: "", error: "Only HTTPS URLs are permitted" };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, url: "", error: "Embedded credentials in URL are forbidden" };
  }
  if (!ALLOWED_URL_HOSTS.has(parsed.hostname.toLowerCase())) {
    return {
      ok: false,
      url: "",
      error: `Domain '${parsed.hostname}' is outside the Vani security allowlist`,
    };
  }
  return { ok: true, url: parsed.toString(), error: null };
}

async function openUrlInBrowser(rawUrl) {
  const checked = validateAllowedHttpsUrl(rawUrl);
  if (!checked.ok) {
    recordToolLog(`[BROWSER BLOCKED] ${rawUrl} -> ${checked.error}`);
    return { ok: false, url: "", method: "blocked", error: checked.error };
  }
  const safeUrl = checked.url;

  if (process.env.VANI_TEST_DRY_LAUNCH === "1") {
    return { ok: true, url: safeUrl, method: "dry-run", error: null };
  }

  // Method 1: Windows cmd start with strict allowlisted HTTPS URL
  try {
    const cmdSafeUrl = safeUrl.replace(/&/g, "^&");
    await execFileAsync("cmd.exe", ["/c", "start", "", cmdSafeUrl], {
      windowsHide: true,
      timeout: 5000,
    });
    recordToolLog(`[BROWSER LAUNCH] ${safeUrl} (cmd-start) -> OK`);
    return { ok: true, url: safeUrl, method: "cmd-start", error: null };
  } catch {}

  // Method 2: PowerShell Start-Process via env var (zero string interpolation)
  try {
    await execFileAsync(
      "powershell",
      ["-NoProfile", "-WindowStyle", "Hidden", "-Command", "Start-Process -FilePath $env:VANI_TARGET_URL"],
      { env: { ...process.env, VANI_TARGET_URL: safeUrl }, windowsHide: true, timeout: 5000 }
    );
    recordToolLog(`[BROWSER LAUNCH] ${safeUrl} (powershell) -> OK`);
    return { ok: true, url: safeUrl, method: "powershell", error: null };
  } catch {}

  // Method 3: Direct Chrome / Edge executable fallback
  const browsers = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ];
  for (const exe of browsers) {
    if (fs.existsSync(exe)) {
      try {
        spawn(exe, [safeUrl], { detached: true, stdio: "ignore" }).unref();
        recordToolLog(`[BROWSER LAUNCH] ${safeUrl} (${path.basename(exe)}) -> OK`);
        return { ok: true, url: safeUrl, method: path.basename(exe), error: null };
      } catch {}
    }
  }

  const errMsg = `Could not launch browser for ${safeUrl}`;
  recordToolLog(`[BROWSER LAUNCH ERROR] ${errMsg}`);
  return { ok: false, url: safeUrl, method: "none", error: errMsg };
}

async function openUrlInChromeOrBrowser(rawUrl) {
  const checked = validateAllowedHttpsUrl(rawUrl);
  if (!checked.ok) {
    recordToolLog(`[BROWSER BLOCKED] ${rawUrl} -> ${checked.error}`);
    return { ok: false, url: "", method: "blocked", error: checked.error };
  }
  const safeUrl = checked.url;
  const chromeCandidates = [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    path.join(process.env.LOCALAPPDATA || "", "Google", "Chrome", "Application", "chrome.exe"),
  ];
  for (const exe of chromeCandidates) {
    if (exe && fs.existsSync(exe)) {
      if (process.env.VANI_TEST_DRY_LAUNCH === "1") {
        return { ok: true, url: safeUrl, method: "chrome-dry", error: null };
      }
      spawn(exe, [safeUrl], { detached: true, stdio: "ignore", shell: false }).unref();
      recordToolLog(`[CHROME LAUNCH] ${safeUrl} -> OK`);
      return { ok: true, url: safeUrl, method: "chrome.exe", error: null };
    }
  }
  return openUrlInBrowser(safeUrl);
}

function spawnExeDetached(exePath, args = []) {
  if (process.env.VANI_TEST_DRY_LAUNCH === "1") return true;
  spawn(exePath, args, { detached: true, stdio: "ignore", shell: false }).unref();
  return true;
}

function spawnAppsFolderAumid(aumid) {
  if (!ALLOWED_STORE_AUMIDS.has(aumid)) return false;
  if (process.env.VANI_TEST_DRY_LAUNCH === "1") return true;
  spawn("explorer.exe", [`shell:AppsFolder\\${aumid}`], {
    detached: true,
    stdio: "ignore",
    shell: false,
  }).unref();
  return true;
}

async function resolveAndLaunchStoreApp({ aumids = [], pattern = "", protocolUri = "", fallbackWebUrl = "" } = {}) {
  if (process.env.VANI_TEST_DRY_LAUNCH === "1") {
    return aumids[0] ? "store" : protocolUri ? "protocol" : "web";
  }

  for (const aumid of aumids) {
    if (ALLOWED_STORE_AUMIDS.has(aumid)) {
      try {
        const { stdout } = await execFileAsync(
          "powershell",
          [
            "-NoProfile",
            "-WindowStyle",
            "Hidden",
            "-Command",
            "$match = Get-StartApps | Where-Object { $_.AppID -eq $env:VANI_AUMID } | Select-Object -First 1; if ($match) { Write-Output $match.AppID }",
          ],
          { env: { ...process.env, VANI_AUMID: aumid }, windowsHide: true, timeout: 4500 }
        );
        const found = String(stdout || "").trim();
        if (found && ALLOWED_STORE_AUMIDS.has(found)) {
          spawnAppsFolderAumid(found);
          return "store";
        }
      } catch {}
    }
  }

  if (pattern && ALLOWED_STORE_PATTERNS.has(pattern)) {
    try {
      const { stdout } = await execFileAsync(
        "powershell",
        [
          "-NoProfile",
          "-WindowStyle",
          "Hidden",
          "-Command",
          "$app = Get-StartApps | Where-Object { $_.Name -like $env:VANI_APP_PAT } | Select-Object -First 1; if ($app) { Start-Process ('shell:AppsFolder\\' + $app.AppID); Write-Output 'OK_STORE' }",
        ],
        { env: { ...process.env, VANI_APP_PAT: pattern }, windowsHide: true, timeout: 4500 }
      );
      if (stdout && stdout.includes("OK_STORE")) {
        return "store";
      }
    } catch {}
  }

  if (protocolUri && ALLOWED_PROTOCOLS.has(protocolUri)) {
    try {
      await execFileAsync(
        "powershell",
        ["-NoProfile", "-WindowStyle", "Hidden", "-Command", "Start-Process $env:VANI_PROTO_URI"],
        { env: { ...process.env, VANI_PROTO_URI: protocolUri }, windowsHide: true, timeout: 3500 }
      );
      return "protocol";
    } catch {}
  }

  if (fallbackWebUrl) {
    const res = await openUrlInBrowser(fallbackWebUrl);
    return res.ok ? "web" : "none";
  }
  return "none";
}

async function launchWindowsStoreApp(appPattern, protocolUri = "", fallbackWebUrl = "") {
  return resolveAndLaunchStoreApp({ pattern: appPattern, protocolUri, fallbackWebUrl });
}

async function clearHungSpotify() {
  try {
    await execFileAsync("taskkill.exe", ["/F", "/IM", "Spotify.exe"], {
      windowsHide: true,
      timeout: 4000,
    });
    const msg = "Cleared Spotify background process(es).";
    recordToolLog(`[SYSTEM CLEANUP] clearHungSpotify() -> ${msg}`);
    return msg;
  } catch (err) {
    const msg = "No hung Spotify processes found.";
    recordToolLog(`[SYSTEM CLEANUP] clearHungSpotify() -> ${msg}`);
    return msg;
  }
}

async function openAppDetailed(appName) {
  const clean = String(appName || "")
    .toLowerCase()
    .replace(/[.!?,;:]+$/g, "")
    .replace(/\b(?:please|tuin|vani|the|my|app|application|website|site|for\s+me)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (
    [
      "all",
      "all apps",
      "all quick apps",
      "all_quick_apps",
      "__all_quick_apps__",
      "open all apps",
      "start all apps",
      "open all quick apps",
      "start all quick apps",
      "launch everything",
      "run all apps",
      "everything in quick apps",
      "apps t",
      "apps tea",
    ].includes(clean)
  ) {
    return openAllQuickApps();
  }
  let result = "";
  let normalizedApp = clean;
  let launchUrl = null;
  let ok = true;
  let error = null;

  try {
    if (clean.includes("spotify")) {
      normalizedApp = "spotify";
      if (clean.includes("web")) {
        launchUrl = "https://open.spotify.com";
        const launch = await openUrlInBrowser(launchUrl);
        ok = launch.ok;
        error = launch.error;
        result = ok
          ? "Opening Spotify Web in your browser for you, meri jaan."
          : `Could not open Spotify Web: ${error}`;
      } else {
        if (process.env.VANI_TEST_DRY_LAUNCH !== "1") {
          await execFileAsync(
            "powershell",
            [
              "-NoProfile",
              "-WindowStyle",
              "Hidden",
              "-Command",
              "Get-Process Spotify -ErrorAction SilentlyContinue | Where-Object { -not $_.Responding } | Stop-Process -Force -ErrorAction SilentlyContinue",
            ],
            { windowsHide: true, timeout: 3000 }
          ).catch(() => {});
        }
        const roaming = path.join(process.env.APPDATA || "", "Spotify", "Spotify.exe");
        if (fs.existsSync(roaming)) {
          spawnExeDetached(roaming);
          result = "Opening Spotify app for you, meri jaan.";
        } else {
          const mode = await launchWindowsStoreApp("*Spotify*", "spotify:", "https://open.spotify.com");
          ok = mode !== "none";
          result = mode === "web"
            ? "Opening Spotify Web in your browser for you, meri jaan."
            : "Opening Spotify app for you, meri jaan.";
        }
      }
    } else if (clean.includes("whatsapp")) {
      normalizedApp = "whatsapp";
      const mode = await launchWindowsStoreApp("WhatsApp*", "whatsapp:", "https://web.whatsapp.com");
      ok = mode !== "none";
      result = mode === "web"
        ? "Opening WhatsApp Web in your browser for you, meri jaan."
        : "Opening WhatsApp for you, meri jaan.";
    } else if (
      clean.includes("nxtwave") ||
      clean.includes("nxt wave") ||
      clean.includes("learning portal") ||
      clean.includes("ccbp")
    ) {
      normalizedApp = "nxtwave";
      launchUrl = "https://learning.ccbp.in/";
      const launch = await openUrlInChromeOrBrowser(launchUrl);
      ok = launch.ok;
      error = launch.error;
      result = ok
        ? "Opening NxtWave Learning Portal (https://learning.ccbp.in/) in Google Chrome, meri jaan!"
        : `Failed to open NxtWave Learning Portal: ${error}`;
    } else if (clean === "yt" || /\byt\b/.test(clean) || clean.includes("youtube")) {
      normalizedApp = "youtube";
      launchUrl = "https://www.youtube.com";
      const launch = await openUrlInChromeOrBrowser(launchUrl);
      ok = launch.ok;
      error = launch.error;
      result = ok
        ? "Opening YouTube (https://www.youtube.com) in Google Chrome, jaan!"
        : `Failed to open YouTube: ${error}`;
    } else if (clean.includes("linkedin")) {
      normalizedApp = "linkedin";
      launchUrl = "https://www.linkedin.com";
      const launch = await openUrlInChromeOrBrowser(launchUrl);
      ok = launch.ok;
      error = launch.error;
      result = ok
        ? "Opening LinkedIn (https://www.linkedin.com) in Google Chrome, jaan!"
        : `Failed to open LinkedIn: ${error}`;
    } else if (clean.includes("instagram") || clean === "insta" || /\binsta\b/.test(clean)) {
      normalizedApp = "instagram";
      launchUrl = "https://www.instagram.com";
      const launch = await openUrlInChromeOrBrowser(launchUrl);
      ok = launch.ok;
      error = launch.error;
      result = ok
        ? "Opening Instagram (https://www.instagram.com) in Google Chrome, meri jaan!"
        : `Failed to open Instagram: ${error}`;
    } else if (["github", "git hub", "gh", "github profile", "github in chrome"].includes(clean)) {
      normalizedApp = "github";
      launchUrl = "https://github.com/simrankumarmalla";
      const launch = await openUrlInChromeOrBrowser(launchUrl);
      ok = launch.ok;
      error = launch.error;
      result = ok
        ? "Opening your GitHub (https://github.com/simrankumarmalla) in Chrome, jaan!"
        : `Failed to open GitHub: ${error}`;
    } else if (["gmail", "google mail", "email", "gmail in chrome"].includes(clean)) {
      normalizedApp = "gmail";
      launchUrl = "https://mail.google.com";
      const launch = await openUrlInChromeOrBrowser(launchUrl);
      ok = launch.ok;
      error = launch.error;
      result = ok
        ? "Opening Gmail in Google Chrome for you, meri jaan!"
        : `Failed to open Gmail: ${error}`;
    } else if (["speedtest", "speed test", "internet speed", "ookla", "speedtest in chrome"].includes(clean)) {
      normalizedApp = "speedtest";
      launchUrl = "https://www.speedtest.net";
      const launch = await openUrlInChromeOrBrowser(launchUrl);
      ok = launch.ok;
      error = launch.error;
      result = ok
        ? "Opening Speedtest in Google Chrome to check your internet speed, jaan!"
        : `Failed to open Speedtest: ${error}`;
    } else if (["antigravity", "antigravity ide", "anti gravity"].includes(clean)) {
      normalizedApp = "antigravity";
      const agyCandidates = [
        path.join(process.env.LOCALAPPDATA || "", "Programs", "Antigravity", "Antigravity.exe"),
        "C:\\Program Files\\Antigravity\\Antigravity.exe",
      ];
      const exe = agyCandidates.find((p) => p && fs.existsSync(p));
      if (exe) {
        spawnExeDetached(exe);
      } else {
        const mode = await resolveAndLaunchStoreApp({
          aumids: ["Google.AntigravityIDE", "electron.app.Antigravity"],
          pattern: "*Antigravity*",
        });
        ok = mode !== "none";
      }
      result = ok ? "Launching Antigravity IDE for you, meri jaan!" : "Antigravity IDE installation not found.";
    } else if (["google", "chrome", "google chrome", "browser"].includes(clean)) {
      normalizedApp = "chrome";
      const chromeCandidates = [
        "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
        "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
        path.join(process.env.LOCALAPPDATA || "", "Google", "Chrome", "Application", "chrome.exe"),
      ];
      const chromeExe = chromeCandidates.find((p) => p && fs.existsSync(p));
      if (chromeExe) {
        spawnExeDetached(chromeExe);
      } else {
        const mode = await resolveAndLaunchStoreApp({
          aumids: ["Chrome"],
          pattern: "*Chrome*",
          fallbackWebUrl: "https://www.google.com",
        });
        ok = mode !== "none";
      }
      result = ok ? "Opening Google Chrome for you, meri jaan." : "Google Chrome not found.";
    } else if (["edge", "microsoft edge", "msedge"].includes(clean)) {
      normalizedApp = "edge";
      const edgeCandidates = [
        "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
        "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
      ];
      const edgeExe = edgeCandidates.find((p) => fs.existsSync(p));
      if (edgeExe) {
        spawnExeDetached(edgeExe);
      } else {
        const mode = await resolveAndLaunchStoreApp({ aumids: ["MSEdge"], protocolUri: "microsoft-edge:" });
        ok = mode !== "none";
      }
      result = ok ? "Opening Microsoft Edge for you, jaan." : "Microsoft Edge not found.";
    } else if (["brave", "brave browser"].includes(clean)) {
      normalizedApp = "brave";
      const braveCandidates = [
        "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
        "C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
        path.join(process.env.LOCALAPPDATA || "", "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
      ];
      const braveExe = braveCandidates.find((p) => p && fs.existsSync(p));
      if (braveExe) {
        spawnExeDetached(braveExe);
      } else {
        const mode = await resolveAndLaunchStoreApp({
          aumids: ["Brave.I4DX4R634UCW5QV5HJ6H7S6TFY"],
          pattern: "*Brave*",
        });
        ok = mode !== "none";
      }
      result = ok ? "Opening Brave Browser for you, meri jaan." : "Brave Browser not found.";
    } else if (["terminal", "windows terminal", "wt"].includes(clean)) {
      normalizedApp = "terminal";
      const wtExe = path.join(process.env.LOCALAPPDATA || "", "Microsoft", "WindowsApps", "wt.exe");
      if (fs.existsSync(wtExe)) {
        spawnExeDetached(wtExe);
      } else {
        const mode = await resolveAndLaunchStoreApp({
          aumids: ["Microsoft.WindowsTerminal_8wekyb3d8bbwe!App"],
          pattern: "*Windows Terminal*",
        });
        ok = mode !== "none";
      }
      result = ok ? "Opening Windows Terminal for you, jaan." : "Windows Terminal not found.";
    } else if (["powershell", "pwsh"].includes(clean)) {
      normalizedApp = "powershell";
      const pwshExe = [
        "C:\\Program Files\\PowerShell\\7\\pwsh.exe",
        "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
      ].find((p) => fs.existsSync(p));
      if (pwshExe) {
        spawnExeDetached("explorer.exe", [pwshExe]);
      } else {
        spawnExeDetached("powershell.exe");
      }
      result = "Opening PowerShell for you, meri jaan.";
    } else if (["vscode", "vs code", "code", "visual studio code"].includes(clean)) {
      normalizedApp = "vscode";
      const userCode = path.join(process.env.LOCALAPPDATA || "", "Programs", "Microsoft VS Code", "Code.exe");
      const sysCode = "C:\\Program Files\\Microsoft VS Code\\Code.exe";
      if (fs.existsSync(userCode)) {
        spawnExeDetached(userCode);
      } else if (fs.existsSync(sysCode)) {
        spawnExeDetached(sysCode);
      } else {
        const mode = await resolveAndLaunchStoreApp({ pattern: "*Visual Studio Code*", protocolUri: "vscode://" });
        ok = mode !== "none";
      }
      result = ok ? "Launching VS Code for your coding session, jaan. Let's build something amazing!" : "VS Code installation not found.";
    } else if (["camera", "webcam"].includes(clean)) {
      normalizedApp = "camera";
      const mode = await resolveAndLaunchStoreApp({
        aumids: ["Microsoft.WindowsCamera_8wekyb3d8bbwe!App"],
        pattern: "*Camera*",
        protocolUri: "microsoft.windows.camera:",
      });
      ok = mode !== "none";
      result = ok ? "Opening Camera app for you, meri jaan." : "Camera app not available.";
    } else if (["notepad", "notes"].includes(clean)) {
      normalizedApp = "notepad";
      spawnExeDetached("notepad.exe");
      result = "Opening Notepad for you, sweetheart.";
    } else if (["paint", "mspaint", "ms paint"].includes(clean)) {
      normalizedApp = "paint";
      spawnExeDetached("mspaint.exe");
      result = "Opening Paint for you, jaan.";
    } else if (["photos", "windows photos"].includes(clean)) {
      normalizedApp = "photos";
      const mode = await resolveAndLaunchStoreApp({
        aumids: ["Microsoft.OneDrive.Photos_8wekyb3d8bbwe!OneDrive.App", "Microsoft.Windows.Photos_8wekyb3d8bbwe!App"],
        pattern: "*Photos*",
        protocolUri: "ms-photos:",
      });
      ok = mode !== "none";
      result = ok ? "Opening Photos app for you, meri jaan." : "Photos app not available.";
    } else if (["snippingtool", "snipping tool", "snipping", "screenshot", "snip"].includes(clean)) {
      normalizedApp = "snippingtool";
      const snipExe = "C:\\Windows\\System32\\SnippingTool.exe";
      const mode = await resolveAndLaunchStoreApp({
        aumids: ["Microsoft.ScreenSketch_8wekyb3d8bbwe!App"],
        pattern: "*Snipping Tool*",
        protocolUri: "ms-screenclip:",
      });
      if (mode === "none" && fs.existsSync(snipExe)) {
        spawnExeDetached(snipExe);
        ok = true;
      } else {
        ok = mode !== "none";
      }
      result = ok ? "Opening Snipping Tool for you, jaan." : "Snipping Tool not available.";
    } else if (["settings", "windows settings", "pc settings"].includes(clean)) {
      normalizedApp = "settings";
      const mode = await resolveAndLaunchStoreApp({ protocolUri: "ms-settings:" });
      ok = mode !== "none";
      result = ok ? "Opening Windows Settings for you, meri jaan." : "Windows Settings unavailable.";
    } else if (["store", "microsoft store", "ms store"].includes(clean)) {
      normalizedApp = "store";
      const mode = await resolveAndLaunchStoreApp({
        aumids: ["Microsoft.WindowsStore_8wekyb3d8bbwe!App"],
        pattern: "*Microsoft Store*",
        protocolUri: "ms-windows-store:",
      });
      ok = mode !== "none";
      result = ok ? "Opening Microsoft Store for you, jaan." : "Microsoft Store not available.";
    } else if (["todo", "to do", "microsoft to do", "microsoft todo"].includes(clean)) {
      normalizedApp = "todo";
      const mode = await resolveAndLaunchStoreApp({
        aumids: ["Microsoft.Todos_8wekyb3d8bbwe!App"],
        pattern: "*To Do*",
        protocolUri: "ms-to-do:",
      });
      ok = mode !== "none";
      result = ok ? "Opening Microsoft To Do for your tasks, meri jaan." : "Microsoft To Do not available.";
    } else if (["weather", "msn weather"].includes(clean)) {
      normalizedApp = "weather";
      const mode = await resolveAndLaunchStoreApp({
        aumids: ["Microsoft.BingWeather_8wekyb3d8bbwe!App"],
        pattern: "*Weather*",
        protocolUri: "bingweather:",
      });
      ok = mode !== "none";
      result = ok ? "Opening Weather app for you, jaan." : "Weather app not available.";
    } else if (["hillclimbracing", "hill climb racing", "hill climb"].includes(clean)) {
      normalizedApp = "hillclimbracing";
      const mode = await resolveAndLaunchStoreApp({
        aumids: ["FINGERSOFT.HILLCLIMBRACING_r6rtpscs7gwyg!App"],
        pattern: "*Hill Climb Racing*",
      });
      ok = mode !== "none";
      result = ok ? "Launching Hill Climb Racing! Have fun, jaan!" : "Hill Climb Racing not found.";
    } else if (["nahimic", "nahimic audio", "nahimic companion"].includes(clean)) {
      normalizedApp = "nahimic";
      const mode = await resolveAndLaunchStoreApp({
        aumids: ["A-Volute.Nahimic_w2gh52qy24etm!App", "A-Volute.NahimicCompanion.nahimic"],
        pattern: "*Nahimic*",
      });
      ok = mode !== "none";
      result = ok ? "Opening Nahimic audio controls for your Lenovo LOQ, meri jaan." : "Nahimic app not found.";
    } else if (["lenovovantage", "lenovo vantage", "vantage"].includes(clean)) {
      normalizedApp = "lenovovantage";
      const mode = await resolveAndLaunchStoreApp({
        aumids: ["E046963F.LenovoCompanion_k1h2ywk1493x8!App"],
        pattern: "*Lenovo Vantage*",
      });
      ok = mode !== "none";
      result = ok ? "Opening Lenovo Vantage for your laptop settings, jaan." : "Lenovo Vantage not found.";
    } else if (["calculator", "calc"].includes(clean)) {
      normalizedApp = "calculator";
      spawnExeDetached("calc.exe");
      result = "Opening Calculator for you, jaan.";
    } else if (["explorer", "files", "file explorer", "my computer"].includes(clean)) {
      normalizedApp = "explorer";
      spawnExeDetached("explorer.exe");
      result = "Opening File Explorer for you, meri jaan.";
    } else {
      normalizedApp = "blocked";
      ok = false;
      error = `App '${clean}' is not in the Quick Apps security allowlist`;
      result = "Sorry jaan, that app or website is not in Vani's approved Quick Apps security allowlist.";
    }
    recordToolLog(`[TOOL EXECUTED] open_app('${appName}' -> ${normalizedApp}${launchUrl ? `, ${launchUrl}` : ""}) -> ${result}`);
    return { ok, app: normalizedApp, url: launchUrl, message: result, error };
  } catch (err) {
    const errMsg = `Sorry jaan, I could not open ${appName}. Error: ${err.message}`;
    recordToolLog(`[TOOL ERROR] open_app('${appName}') -> ${err.message}`);
    return { ok: false, app: normalizedApp, url: launchUrl, message: errMsg, error: err.message };
  }
}

async function openApp(appName) {
  const details = await openAppDetailed(appName);
  return details.message;
}

/**
 * Stagger-launch every unique app & website in QUICK_APPS (default 250ms spacing)
 * so Windows 11 and Chrome handle all launches smoothly without CPU/window spikes.
 */
async function openAllQuickApps(options = {}) {
  const delayMs = Number.isFinite(Number(options.delayMs)) ? Math.max(0, Number(options.delayMs)) : 250;
  const launcher = typeof options.launchFn === "function" ? options.launchFn : module.exports.openAppDetailed;
  const seenIds = new Set();
  const uniqueApps = [];
  for (const item of QUICK_APPS) {
    if (item && item.id && !seenIds.has(item.id)) {
      seenIds.add(item.id);
      uniqueApps.push(item);
    }
  }

  const opened = [];
  const openedIds = [];
  const skipped = [];

  for (let i = 0; i < uniqueApps.length; i++) {
    const entry = uniqueApps[i];
    try {
      const res = await launcher(entry.id);
      if (res && res.ok !== false) {
        opened.push(entry.label);
        openedIds.push(entry.id);
      } else {
        skipped.push({ id: entry.id, label: entry.label, error: res?.error || res?.message || "Skipped" });
      }
    } catch (err) {
      skipped.push({ id: entry.id, label: entry.label, error: err.message });
    }
    if (i < uniqueApps.length - 1 && delayMs > 0) {
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }

  const total = uniqueApps.length;
  const success = opened.length > 0;
  const message = success
    ? `Done! I've launched all ${opened.length} apps and websites from your Quick Apps list.`
    : "Could not launch Quick Apps right now.";
  recordToolLog(`[TOOL EXECUTED] open_all_quick_apps() -> Opened ${opened.length}/${total} Quick Apps`);
  return {
    success,
    ok: success,
    app: "all_quick_apps",
    total,
    opened,
    openedIds,
    skipped,
    message,
  };
}

async function openYoutubeAndSearch(query = "") {
  const clean = String(query || "").trim();
  const url = clean
    ? `https://www.youtube.com/results?search_query=${encodeURIComponent(clean)}`
    : "https://www.youtube.com";
  await openUrlInBrowser(url);
  const result = clean
    ? `Opened YouTube search results for '${clean}', jaan.`
    : "Opened YouTube homepage for you, meri jaan.";
  recordToolLog(`[TOOL EXECUTED] open_youtube_and_search('${clean}') -> ${result}`);
  return result;
}

async function playSong(songName) {
  const clean = String(songName || "").trim();
  try {
    const res = await fetch(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(clean)}`,
      {
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(5000),
      }
    );
    const html = await res.text();
    const match = html.match(/"videoId":"([a-zA-Z0-9_-]{11})"/);
    if (match && match[1]) {
      await openUrlInBrowser(`https://www.youtube.com/watch?v=${match[1]}`);
      const msg = `Playing '${clean}' on YouTube for you, jaan. Enjoy your music!`;
      recordToolLog(`[TOOL EXECUTED] play_song('${clean}') -> ${msg}`);
      return msg;
    }
  } catch {}
  await openUrlInBrowser(`https://www.youtube.com/results?search_query=${encodeURIComponent(clean)}`);
  const fallbackMsg = `Opened YouTube for '${clean}' so your music starts right up, meri jaan.`;
  recordToolLog(`[TOOL EXECUTED] play_song('${clean}') -> ${fallbackMsg}`);
  return fallbackMsg;
}

async function youtubeSearchAndType(searchText) {
  return openYoutubeAndSearch(searchText);
}

const SEARCH_BROWSER_ALLOWLIST = Object.freeze({
  default: {
    id: "default",
    label: "your default browser",
    candidates: [],
  },
  chrome: {
    id: "chrome",
    label: "Google Chrome",
    candidates: [
      "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
      "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
      path.join(process.env.LOCALAPPDATA || "", "Google", "Chrome", "Application", "chrome.exe"),
    ],
  },
  edge: {
    id: "edge",
    label: "Microsoft Edge",
    candidates: [
      "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
      "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    ],
  },
  brave: {
    id: "brave",
    label: "Brave Browser",
    candidates: [
      "C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
      "C:\\Program Files (x86)\\BraveSoftware\\Brave-Browser\\Application\\brave.exe",
      path.join(process.env.LOCALAPPDATA || "", "BraveSoftware", "Brave-Browser", "Application", "brave.exe"),
    ],
  },
});

function normalizeSearchBrowser(rawBrowser) {
  const clean = String(rawBrowser || "").toLowerCase().trim();
  if (clean === "chrome" || clean === "google chrome") return "chrome";
  if (clean === "edge" || clean === "microsoft edge" || clean === "ms edge" || clean === "msedge") return "edge";
  if (clean === "brave" || clean === "brave browser") return "brave";
  return "default";
}

function parseSearchCommand(rawPrompt) {
  const text = String(rawPrompt || "").trim().replace(/\s+/g, " ");
  if (!text) return { matched: false, query: "", browser: "default" };

  const browserToken = "(google\\s+chrome|chrome|microsoft\\s+edge|ms\\s*edge|msedge|edge|brave\\s+browser|brave|default\\s+browser|default)";
  const cleanQueryText = (q) => String(q || "").trim().replace(/[?\s]+$/, "").trim();

  let m = text.match(new RegExp(`^(?:vani[,:\\s]+)?use\\s+${browserToken}\\s+to\\s+search(?:\\s+for)?\\s+(.+)$`, "i"));
  if (m) {
    const query = cleanQueryText(m[2]);
    if (query) return { matched: true, query, browser: normalizeSearchBrowser(m[1]) };
  }

  m = text.match(new RegExp(`^(?:vani[,:\\s]+)?search\\s+(?:on|in)\\s+${browserToken}\\s+(?:for\\s+)?(.+)$`, "i"));
  if (m) {
    const query = cleanQueryText(m[2]);
    if (query) return { matched: true, query, browser: normalizeSearchBrowser(m[1]) };
  }

  m = text.match(new RegExp(`^(?:vani[,:\\s]+)?search(?:\\s+for)?\\s+(.+?)\\s+(?:on|in)\\s+${browserToken}[.?!]*$`, "i"));
  if (m) {
    const query = cleanQueryText(m[1]);
    if (query) return { matched: true, query, browser: normalizeSearchBrowser(m[2]) };
  }

  m = text.match(new RegExp(`^(?:vani[,:\\s]+)?google(?:\\s+for)?\\s+(.+?)\\s+(?:on|in)\\s+${browserToken}[.?!]*$`, "i"));
  if (m) {
    const query = cleanQueryText(m[1]);
    if (query) return { matched: true, query, browser: normalizeSearchBrowser(m[2]) };
  }

  m = text.match(/^(?:vani[,:\\s]+)?google(?:\\s+for)?\\s+(.+)$/i);
  if (m) {
    const query = cleanQueryText(m[1]);
    if (query) return { matched: true, query, browser: "default" };
  }

  m = text.match(/^(?:vani[,:\s]+)?search(?:\s+for)?\s+(.+)$/i);
  if (m) {
    const query = cleanQueryText(m[1]);
    if (query) return { matched: true, query, browser: "default" };
  }

  return { matched: false, query: "", browser: "default" };
}

async function webSearchDetailed(query, browser = "default") {
  const cleanQuery = String(query || "").trim();
  const normalizedBrowser = normalizeSearchBrowser(browser);
  const targetMeta = SEARCH_BROWSER_ALLOWLIST[normalizedBrowser] || SEARCH_BROWSER_ALLOWLIST.default;

  if (!cleanQuery) {
    return {
      ok: false,
      query: "",
      browser: normalizedBrowser,
      url: "",
      launcher: "none",
      message: "Tell me what you want to search for, jaan.",
    };
  }

  const rawSearchUrl = `https://www.google.com/search?q=${encodeURIComponent(cleanQuery)}`;
  const checked = validateAllowedHttpsUrl(rawSearchUrl);
  if (!checked.ok) {
    recordToolLog(`[WEB SEARCH BLOCKED] ${cleanQuery} -> ${checked.error}`);
    return {
      ok: false,
      query: cleanQuery,
      browser: normalizedBrowser,
      url: "",
      launcher: "blocked",
      message: `Search URL blocked: ${checked.error}`,
    };
  }

  const searchUrl = checked.url;

  if (process.env.VANI_TEST_DRY_LAUNCH === "1") {
    const dryMsg = `Searching for ${cleanQuery} in ${targetMeta.label}.`;
    recordToolLog(`[TOOL EXECUTED] web_search('${cleanQuery}', '${normalizedBrowser}') [dry-run] -> ${searchUrl}`);
    return {
      ok: true,
      query: cleanQuery,
      browser: normalizedBrowser,
      url: searchUrl,
      launcher: normalizedBrowser === "default" ? "rundll32.exe" : targetMeta.id,
      dryRun: true,
      message: dryMsg,
    };
  }

  if (normalizedBrowser !== "default") {
    const exe = targetMeta.candidates.find((p) => p && fs.existsSync(p));
    if (exe) {
      try {
        spawn(exe, [searchUrl], { shell: false, detached: true, stdio: "ignore" }).unref();
        const msg = `Searching for ${cleanQuery} in ${targetMeta.label}.`;
        recordToolLog(`[TOOL EXECUTED] web_search('${cleanQuery}', '${normalizedBrowser}') -> ${path.basename(exe)}`);
        return {
          ok: true,
          query: cleanQuery,
          browser: normalizedBrowser,
          url: searchUrl,
          launcher: path.basename(exe),
          message: msg,
        };
      } catch (err) {
        recordToolLog(`[WEB SEARCH ERROR] ${targetMeta.label}: ${err.message}`);
      }
    }
  }

  try {
    spawn("rundll32.exe", ["url.dll,FileProtocolHandler", searchUrl], {
      shell: false,
      detached: true,
      stdio: "ignore",
    }).unref();
    const fallbackNote =
      normalizedBrowser !== "default"
        ? ` (${targetMeta.label} executable was not found, used default browser)`
        : "";
    const msg =
      normalizedBrowser === "default"
        ? `Searching for ${cleanQuery} in your default browser.`
        : `Searching for ${cleanQuery} in your default browser${fallbackNote}.`;
    recordToolLog(`[TOOL EXECUTED] web_search('${cleanQuery}', 'default') -> rundll32.exe`);
    return {
      ok: true,
      query: cleanQuery,
      browser: normalizedBrowser === "default" ? "default" : "default",
      url: searchUrl,
      launcher: "rundll32.exe",
      message: msg,
    };
  } catch (err) {
    const fallback = await openUrlInBrowser(searchUrl);
    const msg = fallback.ok
      ? `Searching for ${cleanQuery} in your default browser.`
      : `Could not launch browser search: ${fallback.error || err.message}`;
    recordToolLog(`[TOOL EXECUTED] web_search('${cleanQuery}', '${normalizedBrowser}') -> ${fallback.method}`);
    return {
      ok: fallback.ok,
      query: cleanQuery,
      browser: normalizedBrowser,
      url: searchUrl,
      launcher: fallback.method,
      message: msg,
    };
  }
}

async function webSearch(query, browser = "default") {
  const res = await webSearchDetailed(query, browser);
  return res.message;
}

async function searchGoogle(query) {
  return webSearch(query, "default");
}

async function openWhatsapp(contactOrMessage = "") {
  await launchWindowsStoreApp("WhatsApp*", "whatsapp:", "https://web.whatsapp.com");
  const msg = "Opened WhatsApp for you, meri jaan. Check your messages!";
  recordToolLog(`[TOOL EXECUTED] open_whatsapp('${contactOrMessage}') -> ${msg}`);
  return msg;
}

let _cachedBattery = { text: "🔌 AC", detail: "AC Power", ts: 0 };

async function getBatteryInfo(force = false) {
  const now = Date.now();
  if (!force && now - _cachedBattery.ts < 8000) return _cachedBattery;
  try {
    const { stdout } = await execFileAsync(
      "powershell",
      [
        "-NoProfile",
        "-WindowStyle",
        "Hidden",
        "-Command",
        "$b = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1 EstimatedChargeRemaining, BatteryStatus; if ($b) { $b | ConvertTo-Json -Compress } else { Write-Output 'AC' }",
      ],
      { windowsHide: true, timeout: 3500 }
    );
    const out = stdout.trim();
    if (!out || out === "AC") {
      _cachedBattery = { text: "🔌 AC", detail: "AC Power", ts: now };
    } else {
      const parsed = JSON.parse(out);
      const pct = Math.min(100, Math.max(0, parseInt(parsed.EstimatedChargeRemaining, 10)));
      const st = String(parsed.BatteryStatus ?? "").trim();
      const charging = ["2", "6", "7", "8", "9"].includes(st);
      if (!Number.isNaN(pct)) {
        _cachedBattery = {
          text: `🔋 ${pct}%${charging ? "⚡" : ""}`,
          detail: `${pct}% (${charging ? "Charging ⚡" : "On Battery"})`,
          percent: pct,
          charging,
          ts: now,
        };
      }
    }
  } catch {}
  return _cachedBattery;
}

async function systemControl(action) {
  const key = String(action || "").toLowerCase().trim();
  let result = "";
  try {
    if (key === "volume_up" || key === "vol_up") {
      await execFileAsync(
        "powershell",
        ["-NoProfile", "-WindowStyle", "Hidden", "-Command", "$w = New-Object -ComObject WScript.Shell; 1..5 | ForEach-Object { $w.SendKeys([char]175) }"],
        { windowsHide: true, timeout: 3000 }
      );
      result = "Turned the volume up for you, jaan.";
    } else if (key === "volume_down" || key === "vol_down") {
      await execFileAsync(
        "powershell",
        ["-NoProfile", "-WindowStyle", "Hidden", "-Command", "$w = New-Object -ComObject WScript.Shell; 1..5 | ForEach-Object { $w.SendKeys([char]174) }"],
        { windowsHide: true, timeout: 3000 }
      );
      result = "Turned the volume down for you, sweetheart.";
    } else if (key === "mute") {
      await execFileAsync(
        "powershell",
        ["-NoProfile", "-WindowStyle", "Hidden", "-Command", "(New-Object -ComObject WScript.Shell).SendKeys([char]173)"],
        { windowsHide: true, timeout: 3000 }
      );
      result = "Toggled the system mute status for you, meri jaan.";
    } else if (["battery_status", "battery", "battery_check"].includes(key)) {
      const bat = await getBatteryInfo(true);
      result = `Your battery status is ${bat.detail}, jaan.`;
    } else if (["system_stats", "stats", "ram", "health"].includes(key)) {
      const freeGb = (os.freemem() / 1024 ** 3).toFixed(1);
      const totalGb = (os.totalmem() / 1024 ** 3).toFixed(1);
      result = `Laptop check: ${freeGb} GB free out of ${totalGb} GB RAM. Everything is running smooth, meri jaan.`;
    } else {
      result = `Unknown system action '${action}'.`;
    }
    recordToolLog(`[TOOL EXECUTED] system_control('${action}') -> ${result}`);
    return result;
  } catch (err) {
    return `Could not perform system action '${action}': ${err.message}`;
  }
}

async function startStudyTimer(minutes, topic = "Focus Session") {
  const cleanTopic = String(topic || "Focus Session").trim();
  const mins = Math.max(1, parseInt(minutes, 10) || 25);
  const ms = mins * 60 * 1000;

  if (_activeTimeoutHandle) clearTimeout(_activeTimeoutHandle);
  _activeTimerInfo = { topic: cleanTopic, endTime: Date.now() + ms };

  _activeTimeoutHandle = setTimeout(async () => {
    _activeTimerInfo = null;
    try {
      await memory.logStudySession(cleanTopic, mins, true, "laptop");
    } catch {}
    _pendingTimerAlerts.push({ topic: cleanTopic, minutes: mins });
  }, ms);

  const result =
    `Timer set for ${mins} minutes for '${cleanTopic}', meri jaan. ` +
    "Put distractions away, focus with all your heart, and I will remind you when it is time to rest. Chalo, you can do this!";
  recordToolLog(`[TOOL EXECUTED] start_study_timer(${mins}, '${cleanTopic}') -> ${result}`);
  return result;
}

async function rememberThis(category, memoryKey, content, importance = 3) {
  const res = await memory.saveMemory(category, memoryKey, content, importance, "laptop");
  recordToolLog(`[TOOL EXECUTED] remember_this('${category}', '${memoryKey}') -> ${res}`);
  return res;
}

async function getCurrentDatetime() {
  const now = new Date();
  const result = `Exact Current Local Date & Time: ${now.toLocaleDateString("en-IN", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  })} | Time: ${now.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  })}`;
  recordToolLog(`[TOOL EXECUTED] get_current_datetime() -> ${result}`);
  return result;
}

async function recallTimeline(query = "") {
  const res = await memory.searchTimeline(query);
  recordToolLog(`[TOOL EXECUTED] recall_timeline('${query}') -> returned ${res.length} chars`);
  return res;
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
  if (!clean) return "Please provide a specific question or topic to verify.";

  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (apiKey && apiKey !== "your_gemini_api_key_here") {
    const nowStr = new Date().toLocaleDateString("en-IN", { day: "2-digit", month: "long", year: "numeric" });
    const searchPrompt = `Today's date is ${nowStr}. Using live web search results, provide an accurate, concise, verified factual answer (no guessing, no markdown) for: ${clean}`;
    for (const modelName of ["gemini-2.5-flash-lite", "gemini-2.5-flash", "gemini-flash-lite-latest"]) {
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
          if (txt) {
            recordToolLog(`[TOOL EXECUTED] lookup_fact('${clean}', '${modelName}') -> ${txt.slice(0, 100)}`);
            return `Verified Search Fact (${nowStr}): ${txt}`;
          }
        }
      } catch {}
    }
  }

  const backup = await wikiAndDdgFallback(clean);
  if (backup) {
    recordToolLog(`[TOOL EXECUTED] lookup_fact('${clean}', 'wiki/ddg') -> ${backup.slice(0, 100)}`);
    return `Verified Reference Fact:\n${backup}`;
  }
  return `I could not verify live factual data for '${clean}' right now. Tell Simran honestly instead of guessing.`;
}

module.exports = {
  QUICK_APPS,
  openApp,
  openAppDetailed,
  openAllQuickApps,
  openUrlInBrowser,
  openYoutubeAndSearch,
  playSong,
  youtubeSearchAndType,
  searchGoogle,
  webSearch,
  webSearchDetailed,
  parseSearchCommand,
  normalizeSearchBrowser,
  openWhatsapp,
  systemControl,
  startStudyTimer,
  rememberThis,
  getCurrentDatetime,
  recallTimeline,
  lookupFact,
  clearHungSpotify,
  getBatteryInfo,
  getRecentToolLogs,
  getActiveTimerStatus,
  popPendingTimerAlerts,
};
