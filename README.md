# ❤️ Vani — AI Life Partner & Study Companion

**Vani** is an offline-first, voice-enabled Windows 11 desktop AI assistant, caring life partner, and personal study companion built with **Node.js + Vanilla HTML/CSS/JS + Three.js + offline `@vladmandic/face-api`** (`https://github.com/simrankumarmalla/Vani-ai`).

---

## 🌟 Architecture & Active Files

- **Terminal CLI & Launcher (`backend/cli.js`, `run_vani.bat`)**: Offline Face ID / scrypt password lock gate, `change pass` & `forgot password` recovery, `face setup`, `recovery setup`, Terminal chat modes (`1`–`3`), and Visual TUI launcher (`4`).
- **Desktop HTTP Server & Security Gate (`backend/server.js`, `backend/auth.js`, `backend/env.js`)**: Localhost-only server with `Host`/`Origin` validation, `X-Vani-Token` sessions, CSP headers, sliding-window rate limiting, and encrypted/hashed credential storage in `%LOCALAPPDATA%\VaniAI\auth.json`.
- **AI Brain & Safety Controls (`backend/brain.js`)**: Multi-model Gemini integration with spend caps (`VANI_DAILY_REQUEST_CAP`, `VANI_MAX_OUTPUT_TOKENS`), `<untrusted_attachment>` upload isolation, and tool-stripping during document/image inspection.
- **Supabase Cloud Memory & Backups (`backend/memory.js`, `supabase_rls.sql`)**: Paragraph-formatted short/long-term memories, timeline lookup, JSON backup export, and Row Level Security SQL policies.
- **Allowlisted Quick Apps & Tools (`backend/tools.js`)**: Launches 30 allowlisted Chrome web apps, browsers, developer tools, Windows 11 utilities, and Lenovo LOQ apps cleanly (`"open all apps"` & single launches) with `shell: false`.
- **Voice & ElevenLabs TTS (`backend/voice.js`)**: Sentence-pipelined ElevenLabs streaming TTS (`eleven_multilingual_v2`, `mp3_44100_128`) using credentials from `%LOCALAPPDATA%\VaniAI\.env`, with free Windows Speech and browser `speechSynthesis` fallbacks.
- **Liquid Glass Frontend (`frontend/`)**: Symmetrical 3D Three.js heart particles (`particles.js`), 60 FPS dual-lip avatar sync (`avatar.js`, `lipsync.js`), offline Face ID (`face-scan.html`, `js/face-scan.js`), and interactive UI (`index.html`, `js/app.js`, `css/style.css`).

---

## 🚀 Quick Start

1. Store your secrets safely outside OneDrive in `%LOCALAPPDATA%\VaniAI\.env` (see `.env.example` for template keys).
2. Run [supabase_rls.sql](supabase_rls.sql) in your Supabase SQL Editor if syncing cloud memories.
3. Launch Vani:
   ```powershell
   node backend/cli.js
   ```
   Or double-click `run_vani.bat`.

