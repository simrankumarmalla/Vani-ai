const path = require("path");

const _isCloudHost =
  String(process.env.RENDER || "").toLowerCase() === "true" ||
  (Boolean(process.env.PORT) && process.platform === "linux" && !process.stdin.isTTY);

if (require.main === module && _isCloudHost) {
  console.log("[Vani] Cloud environment detected -> starting web app/backend/server.js");
  require(path.resolve(__dirname, "..", "web app", "backend", "server.js")).startServer();
  return;
}

require("./env");
const crypto = require("crypto");
const { execFileSync, spawn } = require("child_process");
const fs = require("fs");
const http = require("http");
const os = require("os");
const readline = require("readline");
const auth = require("./auth");
const brain = require("./brain");
const { BASE_DIR } = require("./env");
const memory = require("./memory");
const voice = require("./voice");
const { startServer } = require("./server");

const PORT = parseInt(process.env.VANI_PORT || "5050", 10);
const FRONTEND_DIR = path.resolve(path.join(BASE_DIR, "frontend"));

function launchTuiWindow(url) {
  const edgePath = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
  const chromePath = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";

  if (fs.existsSync(edgePath)) {
    spawn(edgePath, [`--app=${url}`], { detached: true, stdio: "ignore" }).unref();
  } else if (fs.existsSync(chromePath)) {
    spawn(chromePath, [`--app=${url}`], { detached: true, stdio: "ignore" }).unref();
  } else {
    spawn("cmd.exe", ["/c", "start", "", url], { detached: true, stdio: "ignore" }).unref();
  }
}

function getCliBrandLabel() {
  return "VANI";
}

function printBanner() {
  console.log("================================================================");
  console.log(`   ${getCliBrandLabel()}  - AI Life Partner (Terminal Hub)`);
  console.log("================================================================");
  console.log("  1 - Text + Voice Chat (Terminal)");
  console.log("  2 - Hands-Free Voice Partner Mode (Terminal)");
  console.log("  3 - Silent Text-Only Chat (Terminal)");
  console.log("  4 - Launch Vani Pink Visual TUI (3D Heart + Avatar + Full UI)");
  console.log("  5 - Exit");
  console.log("  face setup     - Enroll or remove offline Face ID");
  console.log("  recovery setup - Set OTP Contacts, Security Question, or Recovery Code");
  console.log("================================================================");
}

async function handleInChatCommand(rawInput, {
  promptFn = promptInput,
  activeBrain = brain,
  activeAuth = auth,
} = {}) {
  const cmd = String(rawInput || "").trim().toLowerCase();
  if (["/exit", "exit", "quit", "back", "/back", "menu", "/menu", "stop listening", "bye vani"].includes(cmd)) {
    console.log("Vani: Returning to main menu, meri jaan!\n");
    return { handled: true, leaveMode: true };
  }
  if (cmd === "mood study" || cmd === "/study") {
    activeBrain.setMood("study");
    console.log("Vani: Switched to Study Buddy mode, jaan!");
    return { handled: true, leaveMode: false };
  }
  if (cmd === "mood partner" || cmd === "/partner") {
    activeBrain.setMood("partner");
    console.log("Vani: Switched to Caring Partner mode, meri jaan!");
    return { handled: true, leaveMode: false };
  }
  if (["change pass", "/change pass", "change password"].includes(cmd)) {
    await runChangePasswordFlow(promptFn, activeAuth);
    return { handled: true, leaveMode: false };
  }
  if (cmd === "clear" || cmd === "/clear") {
    if (process.stdout.isTTY && typeof console.clear === "function") {
      console.clear();
    }
    activeBrain.resetHistory();
    console.log("[Cleared current mode chat history]");
    return { handled: true, leaveMode: false };
  }
  return { handled: false, leaveMode: false };
}

async function runTextChatMode(silent = false, deps = {}) {
  const activeVoice = deps.voice || voice;
  const activeBrain = deps.brain || brain;
  const activeAuth = deps.auth || auth;
  const promptFn = deps.promptFn || promptInput;

  activeVoice.setMuted(silent);
  const greeting = "Sunona Simran, meri jaan! I am right here with you. How are you feeling right now?";
  console.log(`\nVani: ${greeting}`);
  if (!silent) {
    await activeVoice.speakToSpeakers(greeting);
  }

  while (true) {
    const input = (await promptFn("\nSimran: ", { mask: false })).trim();
    if (!input) {
      if (pipedEndReached && pipedLineBuffer.length === 0) break;
      continue;
    }
    const cmdRes = await handleInChatCommand(input, {
      promptFn,
      activeBrain,
      activeAuth,
    });
    if (cmdRes.leaveMode) break;
    if (cmdRes.handled) continue;

    process.stdout.write("Vani is thinking...");
    const reply = await activeBrain.ask(input);
    if (process.stdout.isTTY) {
      readline.clearLine(process.stdout, 0);
      readline.cursorTo(process.stdout, 0);
    } else {
      process.stdout.write("\n");
    }
    console.log(`Vani: ${reply}`);
    if (!silent) {
      await activeVoice.speakToSpeakers(reply);
    }
  }
}

async function runHandsFreeMode(deps = {}) {
  const activeVoice = deps.voice || voice;
  const activeBrain = deps.brain || brain;
  const activeAuth = deps.auth || auth;
  const promptFn = deps.promptFn || promptInput;
  const listenMicFn =
    deps.listenMic ||
    ((sec) =>
      typeof activeVoice.listenTerminalMicDetailed === "function"
        ? activeVoice.listenTerminalMicDetailed(sec)
        : Promise.resolve({ ok: true, text: "", error: null }));

  activeBrain.setMood("partner");
  activeVoice.setMuted(false);
  const intro = "Hands-free voice partner mode active, meri jaan! Speak to me anytime or say stop listening.";
  console.log(`\nVani: ${intro}`);
  await activeVoice.speakToSpeakers(intro);

  let showedMicNote = false;
  while (true) {
    // Self-echo suppression: wait until speaker output settles before capturing mic
    while (typeof activeVoice.isSpeakingNow === "function" && activeVoice.isSpeakingNow()) {
      await new Promise((r) => setTimeout(r, 80));
    }
    if (process.env.VANI_CLI_FAST_TEST !== "1") {
      await new Promise((r) => setTimeout(r, 250));
    }

    console.log("\n[Listening on microphone... say 'stop listening' or 'menu' to return]");
    const micRes = await listenMicFn(12);
    let spoken = String(micRes?.text || "").trim();

    if (!micRes?.ok && micRes?.error) {
      if (!showedMicNote) {
        console.log(`[Mic note] ${micRes.error}. You can type below or press Enter to retry microphone.`);
        showedMicNote = true;
      }
      const typed = (await promptFn("Simran (Voice/Text fallback, 'menu' to return): ", { mask: false })).trim();
      if (!typed) {
        if (pipedEndReached && pipedLineBuffer.length === 0) break;
        continue;
      }
      spoken = typed;
    }

    if (!spoken) continue;
    console.log(`Simran (Voice): ${spoken}`);

    const cmdRes = await handleInChatCommand(spoken, {
      promptFn,
      activeBrain,
      activeAuth,
    });
    if (cmdRes.leaveMode) {
      const bye = "Take care, meri jaan! Returning to the main menu.";
      console.log(`Vani: ${bye}`);
      await activeVoice.speakToSpeakers(bye);
      break;
    }
    if (cmdRes.handled) continue;

    const cleaned = spoken.replace(/^(hey|hi|ok|okay)\s+vani[\s,]*/i, "").trim() || spoken;
    const reply = await activeBrain.ask(cleaned);
    console.log(`Vani: ${reply}`);
    await activeVoice.speakToSpeakers(reply);
  }
}

const pipedLineBuffer = [];
let pipedLineWaiters = [];
let pipedRemainder = "";
let pipedReaderAttached = false;
let pipedEndReached = false;

function onPipedStdinData(chunk) {
  pipedRemainder += chunk;
  const lines = pipedRemainder.split(/\r?\n/);
  pipedRemainder = lines.pop() ?? "";
  for (const line of lines) {
    if (pipedLineWaiters.length > 0) {
      const resolve = pipedLineWaiters.shift();
      resolve(line);
    } else {
      pipedLineBuffer.push(line);
    }
  }
}

function onPipedStdinEnd() {
  pipedEndReached = true;
  if (pipedRemainder) {
    pipedLineBuffer.push(pipedRemainder);
    pipedRemainder = "";
  }
  while (pipedLineWaiters.length > 0) {
    const resolve = pipedLineWaiters.shift();
    resolve(pipedLineBuffer.length > 0 ? pipedLineBuffer.shift() : "");
  }
}

function attachPipedLineReader() {
  if (pipedReaderAttached) return;
  pipedReaderAttached = true;
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", onPipedStdinData);
  process.stdin.on("end", onPipedStdinEnd);
  process.stdin.resume();
}

function closeCliHandles() {
  pipedLineWaiters = [];
  if (pipedReaderAttached) {
    process.stdin.removeListener("data", onPipedStdinData);
    process.stdin.removeListener("end", onPipedStdinEnd);
    pipedReaderAttached = false;
  }
  try {
    process.stdin.pause();
  } catch {}
}

async function gracefulExit(code = 0, exitFn = process.exit) {
  try {
    if (typeof voice.stopTerminalAudioAndMic === "function") {
      voice.stopTerminalAudioAndMic();
    }
  } catch {}
  closeCliHandles();
  exitFn(code);
}

function promptInput(promptText, { mask = false } = {}) {
  return new Promise((resolve) => {
    process.stdout.write(promptText);
    if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
      attachPipedLineReader();
      if (pipedLineBuffer.length > 0) {
        if (mask) process.stdout.write("********\n");
        return resolve(pipedLineBuffer.shift());
      }
      pipedLineWaiters.push((line) => {
        if (mask) process.stdout.write("********\n");
        resolve(line);
      });
      return;
    }

    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();

    let buf = "";
    const onData = (data) => {
      const str = data.toString("utf8");
      for (const ch of str) {
        if (ch === "\u0003") {
          process.stdout.write("\n");
          cleanup();
          process.exit(130);
        } else if (ch === "\r" || ch === "\n") {
          process.stdout.write("\n");
          cleanup();
          resolve(buf);
          return;
        } else if (ch === "\u007f" || ch === "\b") {
          if (buf.length > 0) {
            const chars = Array.from(buf);
            chars.pop();
            buf = chars.join("");
            process.stdout.write("\b \b");
          }
        } else if (ch >= " " || ch.charCodeAt(0) > 127) {
          buf += ch;
          process.stdout.write(mask ? "*" : ch);
        }
      }
    };

    const cleanup = () => {
      stdin.removeListener("data", onData);
      if (stdin.isTTY && typeof stdin.setRawMode === "function") {
        stdin.setRawMode(Boolean(wasRaw));
      }
    };

    stdin.on("data", onData);
  });
}

async function runFirstTimeSetup() {
  console.log("\n================================================================");
  console.log(`   ${getCliBrandLabel()} - First-Time Security Setup (NIST SP 800-63B)`);
  console.log("================================================================");
  console.log("Set a strong password (>= 8 characters; spaces & Unicode allowed).");

  while (true) {
    const pwd = await promptInput("Create Vani Password: ", { mask: true });
    const strength = auth.validatePasswordStrength(pwd);
    if (!strength.ok) {
      console.log(`[!] ${strength.error}`);
      continue;
    }
    const confirm = await promptInput("Confirm Vani Password: ", { mask: true });
    if (pwd !== confirm) {
      console.log("[!] Passwords did not match. Please try again.");
      continue;
    }

    const secQ = (
      await promptInput("Optional Security Question for recovery (Enter to skip): ", { mask: false })
    ).trim();
    let secA = "";
    if (secQ) {
      secA = await promptInput("Security Question Answer: ", { mask: true });
    }

    const setup = auth.setupPassword(pwd, {
      securityQuestion: secQ,
      securityAnswer: secA,
    });
    if (!setup.ok) {
      console.log(`[!] ${setup.error}`);
      continue;
    }

    console.log("\n[SUCCESS] Vani password configured and hashed cleanly (scrypt).");
    console.log("================================================================");
    console.log(`  IMPORTANT — ONE-TIME 8-CHAR RECOVERY CODE: ${setup.recoveryCode}`);
    console.log("  Save this code somewhere safe! It is NOT stored in plaintext.");
    console.log("================================================================\n");
    return true;
  }
}

async function runChangePasswordFlow(promptFn = promptInput, activeAuth = auth) {
  console.log("\n--- Change Vani Password ---");
  const oldPwd = await promptFn("Current Password: ", { mask: true });
  const newPwd = await promptFn("New Password (>= 8 chars): ", { mask: true });
  const confirm = await promptFn("Confirm New Password: ", { mask: true });
  if (newPwd !== confirm) {
    console.log("[!] New passwords did not match.\n");
    return false;
  }
  const res = activeAuth.changePassword(oldPwd, newPwd);
  if (!res.ok) {
    console.log(`[!] ${res.error}\n`);
    return false;
  }
  console.log("[SUCCESS] Vani password updated securely!\n");
  return true;
}

async function runRecoveryWaysSetup(promptFn = promptInput, activeAuth = auth) {
  console.log("\n--- Password Recovery Setup (OTP Contacts, Security Question & Recovery Code) ---");
  const pwd = await promptFn("Confirm Current Password: ", { mask: true });
  const check = activeAuth.verifyPassword(pwd);
  if (!check.ok) {
    console.log(`[!] ${check.error}\n`);
    return false;
  }

  while (true) {
    const status = activeAuth.getAuthStatus();
    const contacts = activeAuth.getRecoveryContacts();
    console.log(`\nRecovery Email   : ${status.hasRecoveryEmail ? contacts.maskedEmail : "Not set"}`);
    console.log(`Recovery Phone   : ${status.hasRecoveryPhone ? contacts.maskedPhone : "Not set"}`);
    console.log(
      `Security Question: ${status.hasSecurityQuestion ? `"${status.securityQuestion}" (Active)` : "Not configured yet"}`
    );
    console.log("Recovery Code    : Active (8-character scrypt-hashed code)");
    console.log("  1 - Set / Update 6-Digit OTP Recovery Contact (Email & Phone)");
    console.log("  2 - Set / Update Security Question & Salt-Hashed Answer");
    console.log("  3 - Regenerate 8-Character Backup Recovery Code");
    console.log("  4 - Back");

    const choice = (await promptFn("Select [1-4]: ", { mask: false })).trim();
    if (choice === "1") {
      const emailIn = (await promptFn("Recovery Email (Enter to keep current): ", { mask: false })).trim();
      const phoneIn = (await promptFn("Recovery Phone (+91... / 7-15 digits, Enter to keep current): ", { mask: false })).trim();
      const payload = {};
      if (emailIn) payload.email = emailIn;
      if (phoneIn) payload.phone = phoneIn;
      const res = activeAuth.updateRecoveryContacts(pwd, payload);
      if (!res.ok) {
        console.log(`[!] ${res.error}`);
      } else {
        console.log(
          `[SUCCESS] Recovery contacts saved! Email: ${res.contacts.maskedEmail || "None"} | Phone: ${res.contacts.maskedPhone || "None"}`
        );
      }
      continue;
    }

    if (choice === "2") {
      const q = (await promptFn("Security Question: ", { mask: false })).trim();
      const a = await promptFn("Security Answer (min 2 chars): ", { mask: true });
      const res = activeAuth.updateSecurityQuestion(pwd, q, a);
      if (!res.ok) {
        console.log(`[!] ${res.error}`);
      } else {
        console.log(`[SUCCESS] Security Question saved: "${res.securityQuestion}"`);
      }
      continue;
    }

    if (choice === "3") {
      const regen = activeAuth.regenerateRecoveryCode(pwd);
      if (!regen.ok) {
        console.log(`[!] ${regen.error}`);
      } else {
        console.log(`\n[SUCCESS] NEW ONE-TIME 8-CHAR RECOVERY CODE: ${regen.recoveryCode}`);
        console.log("Please save this new code safely!");
      }
      continue;
    }

    console.log("");
    return true;
  }
}

async function runForgotPasswordFlow() {
  const status = auth.getAuthStatus();
  console.log("\n--- Vani Password Recovery (Recovery Code / Security Question / 6-Digit OTP) ---");
  if (status.lockedOut) {
    console.log(`[!] Locked for ${status.retryAfterSeconds}s due to repeated failures.\n`);
    return false;
  }

  let recoveryCode = "";
  let securityAnswer = "";
  let otpCode = "";

  if (status.hasSecurityQuestion) {
    console.log("Choose a recovery way:");
    console.log("  1 — 8-Character Recovery Code");
    console.log(`  2 — Security Question ("${status.securityQuestion}")`);
    console.log("  3 — Email/SMS 6-Digit OTP");
    const method = (await promptInput("Select [1/2/3]: ", { mask: false })).trim();
    if (method === "2") {
      securityAnswer = await promptInput("Security Answer: ", { mask: true });
    } else if (method === "3") {
      otpCode = await requestCliRecoveryOtp(status);
      if (!otpCode) return false;
    } else {
      recoveryCode = await promptInput("8-Character Recovery Code: ", { mask: false });
    }
  } else {
    console.log("Choose a recovery way:");
    console.log("  1 — 8-Character Recovery Code");
    console.log("  2 — Email/SMS 6-Digit OTP");
    const method = (await promptInput("Select [1/2]: ", { mask: false })).trim();
    if (method === "2") {
      otpCode = await requestCliRecoveryOtp(status);
      if (!otpCode) return false;
    } else {
      recoveryCode = await promptInput("8-Character Recovery Code: ", { mask: false });
    }
  }

  const newPwd = await promptInput("New Password (>= 8 chars): ", { mask: true });
  const confirm = await promptInput("Confirm New Password: ", { mask: true });
  if (newPwd !== confirm) {
    console.log("[!] New passwords did not match.\n");
    return false;
  }

  const res = otpCode
    ? auth.verifyOtpAndResetPassword({ code: otpCode, newPassword: newPwd })
    : auth.recoverWithProof({ recoveryCode, securityAnswer, newPassword: newPwd });
  if (!res.ok) {
    console.log(`[!] ${res.error}\n`);
    return false;
  }

  console.log("\n[SUCCESS] Password reset cleanly and unlocked!");
  console.log(`  NEW ONE-TIME 8-CHAR RECOVERY CODE: ${res.recoveryCode}`);
  console.log("  Please save your new recovery code safely.\n");
  return true;
}

async function requestCliRecoveryOtp(status) {
  const contacts = auth.getRecoveryContacts();
  const available = [];
  if (status.hasRecoveryEmail && contacts.otpDelivery.emailConfigured) {
    available.push({ channel: "email", label: `Email (${contacts.maskedEmail})` });
  }
  if (status.hasRecoveryPhone && contacts.otpDelivery.phoneConfigured) {
    available.push({ channel: "phone", label: `SMS (${contacts.maskedPhone})` });
  }
  if (!available.length) {
    console.log("[!] Configure a recovery email or phone and its delivery service before using OTP recovery.");
    return "";
  }

  let channel = available[0].channel;
  if (available.length > 1) {
    console.log("Choose where to send the code:");
    available.forEach((option, index) => console.log(`  ${index + 1} — ${option.label}`));
    const choice = (await promptInput("Select delivery [1/2]: ", { mask: false })).trim();
    channel = available[Number(choice) - 1]?.channel || "";
    if (!channel) {
      console.log("[!] Choose a valid recovery delivery option.");
      return "";
    }
  }

  const request = await auth.requestPasswordResetOtp(channel);
  if (!request.ok) {
    console.log(`[!] ${request.error}`);
    return "";
  }
  console.log(`[SUCCESS] A 6-digit code was sent to ${request.maskedTarget}.`);
  return (await promptInput("6-Digit Verification Code: ", { mask: false })).trim();
}

function findLocalBrowserExe() {
  const candidates = [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  ];
  for (const exe of candidates) {
    if (fs.existsSync(exe)) return exe;
  }
  return null;
}

function runCliFaceScanBridge({ mode = "verify", timeoutMs = 8000 } = {}) {
  const nonce = crypto.randomBytes(16).toString("hex");
  const effectiveTimeout = Math.max(
    1000,
    parseInt(process.env.VANI_FACE_TIMEOUT_MS || String(timeoutMs), 10) || timeoutMs
  );

  let settled = false;
  let server = null;
  let browserChild = null;
  let timer = null;
  let tempUserDir = null;
  let resolveOuter = null;

  const cleanup = () => {
    if (timer) { clearTimeout(timer); timer = null; }
    if (browserChild) {
      try { browserChild.kill(); } catch {}
      browserChild = null;
    }
    if (server) {
      try { server.close(); } catch {}
      server = null;
    }
    if (tempUserDir) {
      try { fs.rmSync(tempUserDir, { recursive: true, force: true }); } catch {}
      tempUserDir = null;
    }
  };

  const finish = (payload) => {
    if (settled) return;
    settled = true;
    cleanup();
    if (resolveOuter) resolveOuter(payload);
  };

  const promise = new Promise((resolve) => {
    resolveOuter = resolve;

    if (process.env.VANI_CLI_FACE_HELPER === "skip") {
      setTimeout(() => finish({ ok: false, skipped: true, error: "Face scan skipped" }), 50);
      return;
    }

    const browserExe = findLocalBrowserExe();
    if (!browserExe) {
      finish({ ok: false, error: "No local Edge/Chrome browser found for camera capture" });
      return;
    }

    server = http.createServer((req, res) => {
      const host = String(req.headers.host || "").toLowerCase();
      if (!host.startsWith("127.0.0.1:") && !host.startsWith("localhost:")) {
        res.writeHead(403);
        return res.end("Forbidden");
      }
      const urlObj = new URL(req.url, `http://${host}`);
      const pathname = decodeURIComponent(urlObj.pathname);

      if (pathname === "/cli-face-callback" && req.method === "POST") {
        const chunks = [];
        req.on("data", (c) => chunks.push(c));
        req.on("end", () => {
          let body = {};
          try { body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); } catch {}
          if (body.token !== nonce) {
            res.writeHead(403, { "Content-Type": "application/json" });
            return res.end(JSON.stringify({ matched: false, stop: true }));
          }
          if (body.error) {
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ matched: false, stop: true }));
            finish({ ok: false, error: body.error });
            return;
          }
          if (mode === "enroll") {
            const valid = auth.validateFaceDescriptor(body.descriptor);
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ matched: valid.ok, stop: true }));
            finish(valid.ok ? { ok: true, descriptor: valid.value } : { ok: false, error: valid.error });
            return;
          }
          const verifyRes = auth.verifyFaceDescriptor(
            body.descriptor,
            auth.DEFAULT_FACE_THRESHOLD,
            { trackFailures: false }
          );
          res.writeHead(200, { "Content-Type": "application/json" });
          res.end(JSON.stringify({ matched: verifyRes.ok, stop: Boolean(verifyRes.lockedOut) }));
          if (verifyRes.ok) {
            finish({ ok: true, distance: verifyRes.distance, method: "face" });
          } else if (verifyRes.lockedOut) {
            finish({ ok: false, lockedOut: true, retryAfterSeconds: verifyRes.retryAfterSeconds, error: verifyRes.error });
          }
        });
        return;
      }

      const rel = pathname === "/" ? "face-scan.html" : pathname.replace(/^\/+/, "");
      const target = path.resolve(FRONTEND_DIR, rel);
      if (target !== FRONTEND_DIR && !target.startsWith(FRONTEND_DIR + path.sep)) {
        res.writeHead(403);
        return res.end("Forbidden");
      }
      if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
        res.writeHead(404);
        return res.end("Not Found");
      }
      const ext = path.extname(target).toLowerCase();
      const mimeMap = {
        ".html": "text/html; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".bin": "application/octet-stream",
        ".wasm": "application/wasm",
      };
      res.writeHead(200, {
        "Content-Type": mimeMap[ext] || "application/octet-stream",
        "Content-Security-Policy": "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; media-src 'self' blob:; connect-src 'self' blob: data:;",
        "Cache-Control": "no-store",
      });
      fs.createReadStream(target).pipe(res);
    });

    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (!addr || typeof addr !== "object") {
        return finish({ ok: false, error: "Could not start local Face ID scan bridge" });
      }
      tempUserDir = fs.mkdtempSync(path.join(os.tmpdir(), "vani-face-"));
      const scanUrl = `http://127.0.0.1:${addr.port}/face-scan.html?mode=${mode}&token=${nonce}&timeout=${effectiveTimeout - 300}`;
      browserChild = spawn(
        browserExe,
        [
          "--headless=new",
          "--use-fake-ui-for-media-stream",
          "--disable-gpu-sandbox",
          "--disable-extensions",
          "--disable-sync",
          "--no-first-run",
          "--no-default-browser-check",
          `--user-data-dir=${tempUserDir}`,
          scanUrl,
        ],
        { windowsHide: true, stdio: "ignore" }
      );
      browserChild.on("error", (err) => {
        finish({ ok: false, error: `Face scan helper error: ${err.message}` });
      });
    });

    timer = setTimeout(() => {
      finish({ ok: false, timedOut: true, error: "Face scan timed out" });
    }, effectiveTimeout);
  });

  return {
    promise,
    abort: () => finish({ ok: false, aborted: true }),
  };
}

function promptInputWithAbort(promptText, { mask = false } = {}) {
  let cancelFn = () => {};
  const promise = new Promise((resolve) => {
    if (promptText) process.stdout.write(promptText);
    if (!process.stdin.isTTY || typeof process.stdin.setRawMode !== "function") {
      attachPipedLineReader();
      if (pipedLineBuffer.length > 0) {
        if (mask) process.stdout.write("********\n");
        return resolve({ aborted: false, value: pipedLineBuffer.shift() });
      }
      const waiter = (line) => {
        if (mask) process.stdout.write("********\n");
        resolve({ aborted: false, value: line });
      };
      pipedLineWaiters.push(waiter);
      cancelFn = () => {
        const idx = pipedLineWaiters.indexOf(waiter);
        if (idx !== -1) pipedLineWaiters.splice(idx, 1);
        resolve({ aborted: true, value: "" });
      };
      return;
    }

    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();

    let buf = "";
    const cleanup = () => {
      stdin.removeListener("data", onData);
      if (stdin.isTTY && typeof stdin.setRawMode === "function") {
        stdin.setRawMode(Boolean(wasRaw));
      }
    };
    cancelFn = () => {
      cleanup();
      resolve({ aborted: true, value: "" });
    };

    const onData = (data) => {
      const str = data.toString("utf8");
      for (const ch of str) {
        if (ch === "\u0003") {
          process.stdout.write("\n");
          cleanup();
          process.exit(130);
        } else if (ch === "\r" || ch === "\n") {
          process.stdout.write("\n");
          cleanup();
          resolve({ aborted: false, value: buf });
          return;
        } else if (ch === "\u007f" || ch === "\b") {
          if (buf.length > 0) {
            const chars = Array.from(buf);
            chars.pop();
            buf = chars.join("");
            process.stdout.write("\b \b");
          }
        } else if (ch >= " " || ch.charCodeAt(0) > 127) {
          buf += ch;
          process.stdout.write(mask ? "*" : ch);
        }
      }
    };

    stdin.on("data", onData);
  });

  return { promise, cancel: cancelFn };
}

async function runCliFaceSetup(deps = {}) {
  const promptFn = deps.promptFn || promptInput;
  const activeAuth = deps.auth || auth;
  const captureFaceFn =
    deps.captureFace ||
    (({ mode = "enroll", timeoutMs = 25000 } = {}) => runCliFaceScanBridge({ mode, timeoutMs }).promise);

  console.log("\n--- Vani Offline Face ID Setup ---");
  console.log(`Auth Store: ${activeAuth.getAuthFilePath()}`);
  console.log(`Status    : ${activeAuth.isFaceEnrolled() ? "Enrolled (Active)" : "Not enrolled"}`);
  console.log("  1 - Enroll / Update Face ID using webcam (captures 3 crisp frames)");
  console.log("  2 - Remove Face ID");
  console.log("  3 - Back");

  const choice = (await promptFn("Select [1-3]: ", { mask: false })).trim();
  if (choice !== "1" && choice !== "2") {
    console.log("");
    return false;
  }

  const currentPassword = await promptFn("Confirm Current Password: ", { mask: true });
  const pwdCheck = activeAuth.verifyPassword(currentPassword);
  if (!pwdCheck.ok) {
    console.log(`[!] ${pwdCheck.error}\n`);
    return false;
  }

  if (choice === "2") {
    const res = activeAuth.removeFaceDescriptor();
    console.log(res.ok ? "[SUCCESS] Face ID disabled and deleted from auth.json.\n" : `[!] ${res.error}\n`);
    return Boolean(res.ok);
  }

  console.log("[Face ID] Look into your laptop camera to enroll Simran (up to 25s)...");
  try {
    const scanRes = await captureFaceFn({ mode: "enroll", timeoutMs: 25000 });
    if (!scanRes || !scanRes.ok || !scanRes.descriptor) {
      console.log(
        `[!] Could not capture webcam Face ID: ${scanRes?.error || "No face detected"}. Ensure your camera is connected and allowed in Windows Privacy settings.\n`
      );
      return false;
    }
    const enrollRes = activeAuth.enrollFaceDescriptor(currentPassword, scanRes.descriptor);
    if (enrollRes.ok) {
      console.log("[SUCCESS] Simran's Face ID enrolled locally into %LOCALAPPDATA%\\VaniAI\\auth.json!\n");
      return true;
    }
    console.log(`[!] ${enrollRes.error}\n`);
    return false;
  } catch (err) {
    console.log(`[!] Camera hardware capture failed safely: ${err.message}\n`);
    return false;
  }
}

async function ensureCliAuthenticated() {
  if (!auth.isConfigured()) {
    return runFirstTimeSetup();
  }

  const initialStatus = auth.getAuthStatus();
  if (!initialStatus.lockedOut && auth.isFaceEnrolled()) {
    console.log(
      "[Face ID] Scanning webcam for Simran... (or press Enter / type password to unlock manually)"
    );
    const bridge = runCliFaceScanBridge({ mode: "verify", timeoutMs: 18000 });
    const manual = promptInputWithAbort("", { mask: true });

    const winner = await Promise.race([
      bridge.promise.then((res) => ({ kind: "face", res })),
      manual.promise.then((res) => ({ kind: "manual", res })),
    ]);

    if (winner.kind === "face") {
      manual.cancel();
      if (winner.res.ok) {
        console.log("\nFace recognized! Welcome back, Simran ❤️\n");
        return true;
      }
      if (winner.res.lockedOut) {
        console.log(`\n[LOCKOUT] ${winner.res.error}`);
      } else {
        console.log("\n[Face ID] No matching face within 18s — falling back to password unlock.");
      }
    } else {
      bridge.abort();
      const typed = String(winner.res?.value || "");
      const cmd = typed.trim().toLowerCase();
      if (cmd === "forgot password" || cmd === "forgot") {
        const recovered = await runForgotPasswordFlow();
        if (recovered) return true;
      } else if (cmd === "change pass" || cmd === "change password") {
        await runChangePasswordFlow();
      } else if (typed.length > 0) {
        const passRes = auth.verifyPassword(typed);
        if (passRes.ok) {
          console.log("[UNLOCKED] Welcome back, Simran!\n");
          return true;
        }
        console.log(`[!] ${passRes.error}`);
      }
    }
  }

  while (true) {
    const status = auth.getAuthStatus();
    if (status.lockedOut) {
      console.log(
        `[LOCKOUT] Too many failed attempts. Please wait ${status.retryAfterSeconds}s before retrying.`
      );
      await new Promise((r) => setTimeout(r, Math.min(status.retryAfterSeconds, 35) * 1000));
      continue;
    }

    const input = await promptInput(
      "Enter Vani Password (or type 'forgot password' / 'change pass'): ",
      { mask: true }
    );
    const cmd = input.trim().toLowerCase();

    if (cmd === "forgot password" || cmd === "forgot") {
      const recovered = await runForgotPasswordFlow();
      if (recovered) return true;
      continue;
    }
    if (cmd === "change pass" || cmd === "change password") {
      await runChangePasswordFlow();
      continue;
    }

    const res = auth.verifyPassword(input);
    if (res.ok) {
      console.log("[UNLOCKED] Welcome back, Simran!\n");
      return true;
    }
    console.log(`[!] ${res.error}`);
  }
}

async function runCliSession(deps = {}) {
  const promptFn = deps.promptFn || promptInput;
  const activeAuth = deps.auth || auth;
  const activeBrain = deps.brain || brain;
  const activeVoice = deps.voice || voice;
  const startTuiFn = deps.startServer || startServer;
  const launchWindowFn = deps.launchTuiWindow || launchTuiWindow;
  const exitFn = deps.exitFn || process.exit;
  const skipAuth = Boolean(deps.skipAuth);

  if (!skipAuth) {
    await ensureCliAuthenticated();
  }
  if (memory._initPromise) {
    await memory._initPromise.catch(() => {});
  }

  while (true) {
    printBanner();

    const answer = await promptFn(
      "\nChoose mode [1-5], 'face setup', or 'recovery setup' and press Enter (default 4): ",
      { mask: false }
    );

    const trimmed = String(answer || "").trim().toLowerCase();
    const choice = trimmed || (pipedEndReached ? "5" : "4");

    if (choice === "face setup" || choice === "face") {
      await runCliFaceSetup({ ...deps, promptFn, auth: activeAuth });
      continue;
    } else if (["recovery setup", "recovery", "security setup"].includes(choice)) {
      await runRecoveryWaysSetup(promptFn, activeAuth);
      continue;
    } else if (choice === "1") {
      await runTextChatMode(false, { promptFn, voice: activeVoice, brain: activeBrain, auth: activeAuth });
      continue;
    } else if (choice === "2") {
      await runHandsFreeMode({ ...deps, promptFn, voice: activeVoice, brain: activeBrain, auth: activeAuth });
      continue;
    } else if (choice === "3") {
      await runTextChatMode(true, { promptFn, voice: activeVoice, brain: activeBrain, auth: activeAuth });
      continue;
    } else if (choice === "4") {
      console.log("\nLaunching Vani Pink Visual TUI (Three.js 3D Heart + Live Avatar)...");
      if (process.env.VANI_NO_BROWSER !== "1" && !deps.skipPortKill) {
        try {
          execFileSync(
            "powershell",
            [
              "-NoProfile",
              "-Command",
              `Get-NetTCPConnection -LocalPort ${PORT} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }`,
            ],
            { stdio: "ignore", timeout: 3000 }
          );
        } catch {}
      }
      const srv = startTuiFn(deps.port || PORT);
      if (process.env.VANI_NO_BROWSER !== "1") {
        setTimeout(() => {
          launchWindowFn(`http://127.0.0.1:${deps.port || PORT}`);
          console.log("Vani Visual TUI opened! Keep this terminal open while chatting (Ctrl+C to close server).");
        }, 600);
      }
      return { launchedTui: true, server: srv };
    } else if (["5", "exit", "quit", "bye"].includes(choice)) {
      console.log("Bye meri jaan!");
      await gracefulExit(0, exitFn);
      return { exited: true };
    } else {
      console.log(`[!] Unknown menu option "${trimmed}". Enter 1-5, 'face setup', or 'recovery setup'.`);
    }
  }
}

async function main() {
  process.on("SIGINT", () => {
    gracefulExit(0).catch(() => process.exit(0));
  });
  await runCliSession();
}

if (require.main === module) {
  main();
}

module.exports = {
  printBanner,
  ensureCliAuthenticated,
  runCliFaceScanBridge,
  runCliFaceSetup,
  runForgotPasswordFlow,
  runRecoveryWaysSetup,
  runChangePasswordFlow,
  runTextChatMode,
  runHandsFreeMode,
  handleInChatCommand,
  runCliSession,
  gracefulExit,
  closeCliHandles,
};
