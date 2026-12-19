# Vani AI — Cloud Web App (Vercel + Render + Supabase + Google OAuth)

Deployable web edition of **Vani AI** separating static frontend hosting on **Vercel** (`web app/frontend/`) from the authenticated Express API backend on **Render** (`web app/backend/`), backed by **Supabase** per-user storage and **Google OAuth 2.0**.

---

## Theme 7: Personal Assistant Agents

> **Theme 7: Personal Assistant Agents**
> **Scenario-Based Challenge**
> Generic AI assistants forget who the user is and give the same advice to everyone. People need assistants that remember their goals, habits and preferences and help them over weeks, not just in one chat. Design a personal agent that builds a profile of the user over time, plans actions for them and adapts its suggestions as things change. Participants could focus on areas such as study coaching, career guidance, fitness, finance habits or daily productivity.
> **Theme-Specific Requirements**
> - Store long-term memory about the user (goals, preferences, past progress) in the database.
> - Use that memory to personalize plans and responses.
> - Let users view, edit and delete what the agent remembers.
> - Support proactive suggestions, such as daily plans or reminders, not only replies to questions.
> - Track progress over time and adjust the plan based on it.

See [`THEME_7.md`](./THEME_7.md) for the exact architecture and endpoint mapping.

---

## Folder Structure

```text
web app/
├── README.md
├── THEME_7.md
├── backend/                  # Deploy on Render (Node.js + Express)
│   ├── package.json
│   ├── render.yaml
│   ├── .env.example
│   ├── supabase_schema.sql
│   ├── env.js
│   ├── auth.js
│   ├── memory.js
│   ├── brain.js
│   ├── voice.js
│   └── server.js
└── frontend/                 # Deploy on Vercel (Static HTML/CSS/JS + Three.js)
    ├── vercel.json
    ├── config.js
    ├── index.html
    ├── favicon.svg
    ├── assets/
    ├── css/
    ├── js/
    └── vendor/
```

---

## Step 1: Supabase Database, Row-Level Security (RLS) & Backups

1. Open your Supabase project -> **SQL Editor**.
2. Paste and execute [`backend/supabase_schema.sql`](./backend/supabase_schema.sql).
   - This enables **Row-Level Security (`ENABLE ROW LEVEL SECURITY`)** on every user table (`users`, `user_memories`, `user_goals`, `progress_logs`, `proactive_suggestions`, `chat_history`, `user_agent_configs`), revokes `anon`/`public` table grants, and creates per-user `auth.uid()` isolation policies alongside backend `service_role` access.
3. Copy your **Project URL** (`SUPABASE_URL`) and **Service Role Key** (`SUPABASE_SERVICE_KEY` — backend only, never exposed to Vercel/frontend).
4. **Database Backups:** Enable **Daily Backups / Point-in-Time Recovery (PITR)** in **Supabase Dashboard → Database → Backups**, or run periodic logical exports (`pg_dump` / CSV exports) before schema migrations. Users can also delete their own account and all associated rows anytime via **⋮ → Settings → Delete Account** (`DELETE /api/account`).

---

## Step 2: Google OAuth 2.0 Setup

1. Open **Google Cloud Console** -> **APIs & Services** -> **Credentials**.
2. Create an **OAuth 2.0 Client ID** (Web application).
3. Add Authorized JavaScript origins:
   - Your Vercel URL (e.g. `https://your-vani-app.vercel.app`)
   - For local testing: `http://127.0.0.1:3000` or `http://localhost:5173`
4. Copy the `GOOGLE_CLIENT_ID`.

---

## Step 3: Deploy Backend on Render (`web app/backend`)

1. Connect this GitHub repository to **Render** (`New Web Service` or Blueprint via `web app/backend/render.yaml`).
2. Set **Root Directory** to `web app/backend`.
3. Configure Environment Variables in Render (never commit real values):
   - `NODE_ENV=production`
   - `ALLOWED_ORIGIN=https://your-vani-app.vercel.app`
   - `GOOGLE_CLIENT_ID=<your-google-client-id>`
   - `SESSION_SECRET=<random-64-char-hex-secret>`
   - `SUPABASE_URL=<your-supabase-url>`
   - `SUPABASE_SERVICE_KEY=<your-supabase-service-role-key>`
   - `GEMINI_API_KEY=<your-gemini-api-key>`
   - `ELEVENLABS_API_KEY=<your-elevenlabs-api-key>`
   - `ELEVENLABS_VOICE_ID=EXAVITQu4vr4xnSDxMaL`
   - `ELEVENLABS_MODEL_ID=eleven_multilingual_v2`
4. Deploy and copy your live Render backend URL (e.g. `https://vani-api.onrender.com`).

---

## Step 4: Deploy Frontend on Vercel (`web app/frontend`)

1. Update `window.VANI_API_BASE_URL` in `web app/frontend/config.js` to your Render backend URL (e.g. `"https://vani-api.onrender.com"`), and optionally set `window.VANI_GOOGLE_CLIENT_ID` (also served automatically from `/api/auth/config`).
2. Import this repo on **Vercel** with **Root Directory** set to `web app/frontend` and Framework Preset **Other** (static site).
3. Deploy — Vercel serves the Liquid Glass UI with `vercel.json` SPA rewrites and communicates securely over HTTPS with `credentials: "include"`.

---

## Local Development

```bash
cd "web app/backend"
npm install
# Create a local .env from .env.example (never committed)
npm start
```

Open `http://127.0.0.1:3000` in your browser (note: the backend serves `web app/frontend/` automatically for local development too when present).

