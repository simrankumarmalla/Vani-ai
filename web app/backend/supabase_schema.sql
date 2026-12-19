-- =============================================================================
-- Vani AI Cloud Schema (Theme 7: Personal Assistant Agents + Google OAuth)
-- Execute in Supabase SQL Editor before deploying Render backend.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Authenticated Users (Google OAuth & Email/Password)
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT UNIQUE NOT NULL,
  name TEXT DEFAULT '',
  password_hash TEXT,
  auth_provider TEXT NOT NULL DEFAULT 'email',
  google_sub TEXT UNIQUE,
  avatar_url TEXT DEFAULT '',
  reset_code_hash TEXT,
  reset_code_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.users
  ALTER COLUMN id SET DEFAULT gen_random_uuid();
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS email TEXT;
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS name TEXT DEFAULT '';
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS password_hash TEXT;
ALTER TABLE public.users
  ALTER COLUMN password_hash DROP NOT NULL;
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS auth_provider TEXT NOT NULL DEFAULT 'email';
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS google_sub TEXT;
ALTER TABLE public.users
  ALTER COLUMN google_sub DROP NOT NULL;
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS avatar_url TEXT DEFAULT '';
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS reset_code_hash TEXT;
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS reset_code_expires_at TIMESTAMPTZ;
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW();
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW();
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'full_name'
  ) THEN
    ALTER TABLE public.users ALTER COLUMN full_name DROP NOT NULL;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS idx_users_email ON public.users(email);
CREATE INDEX IF NOT EXISTS idx_users_google_sub ON public.users(google_sub);

-- 2. Long-Term Personal Memories (per user_id)
CREATE TABLE IF NOT EXISTS public.user_memories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('goal', 'preference', 'habit', 'fact', 'progress')),
  content TEXT NOT NULL,
  importance INTEGER DEFAULT 3 CHECK (importance BETWEEN 1 AND 5),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_memories_user ON public.user_memories(user_id, updated_at DESC);

-- 3. User Goals & Adaptive Action Plans (per user_id)
CREATE TABLE IF NOT EXISTS public.user_goals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  domain TEXT NOT NULL CHECK (domain IN ('study', 'career', 'fitness', 'finance', 'productivity')),
  target_date DATE,
  current_plan TEXT DEFAULT '',
  progress_percent INTEGER DEFAULT 0 CHECK (progress_percent >= 0 AND progress_percent <= 100),
  status TEXT DEFAULT 'active' CHECK (status IN ('active', 'completed', 'paused')),
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_goals_user ON public.user_goals(user_id, updated_at DESC);

-- 4. Progress Tracking Logs (per user_id & goal_id)
CREATE TABLE IF NOT EXISTS public.progress_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  goal_id UUID NOT NULL REFERENCES public.user_goals(id) ON DELETE CASCADE,
  note TEXT NOT NULL,
  delta_percent INTEGER DEFAULT 0,
  mood TEXT DEFAULT 'partner',
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_progress_logs_goal ON public.progress_logs(goal_id, created_at DESC);

-- 5. Proactive Daily Plans, Reminders & Adaptations (per user_id)
CREATE TABLE IF NOT EXISTS public.proactive_suggestions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  suggestion_type TEXT NOT NULL CHECK (suggestion_type IN ('daily_plan', 'reminder', 'adaptation')),
  status TEXT DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'dismissed')),
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_proactive_suggestions_user ON public.proactive_suggestions(user_id, created_at DESC);

-- 6. Cross-Session Chat History (per user_id & mode/mood)
CREATE TABLE IF NOT EXISTS public.chat_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  mood TEXT NOT NULL DEFAULT 'mode_1' CHECK (char_length(mood) BETWEEN 1 AND 64),
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE public.chat_history
  DROP CONSTRAINT IF EXISTS chat_history_mood_check;
ALTER TABLE public.chat_history
  ADD CONSTRAINT chat_history_mood_check CHECK (char_length(mood) BETWEEN 1 AND 64);
CREATE INDEX IF NOT EXISTS idx_chat_history_user_mood ON public.chat_history(user_id, mood, created_at DESC);

-- 7. Per-User Personalized Agent Config (Tone, Renameable Modes, Quick Apps)
CREATE TABLE IF NOT EXISTS public.user_agent_configs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID UNIQUE NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  email TEXT DEFAULT '',
  onboarding_completed BOOLEAN NOT NULL DEFAULT FALSE,
  agent_name TEXT NOT NULL DEFAULT 'VANI',
  user_nickname TEXT NOT NULL DEFAULT '',
  tone_prompt TEXT NOT NULL DEFAULT 'Warm, natural, supportive, and concise',
  custom_modes JSONB NOT NULL DEFAULT '[
    {"id":"mode_1","label":"Study","theme":"blue","tone":"Clear, focused, encouraging"},
    {"id":"mode_2","label":"Life Partner","theme":"pink","tone":"Warm, affectionate, attentive"}
  ]'::jsonb,
  quick_apps JSONB NOT NULL DEFAULT '[
    {"id":"nxtwave","name":"NxtWave","url":"https://learning.ccbp.in/","category":"web"},
    {"id":"youtube","name":"YouTube","url":"https://www.youtube.com","category":"web"},
    {"id":"github","name":"GitHub","url":"https://github.com","category":"web"},
    {"id":"gmail","name":"Gmail","url":"https://mail.google.com","category":"web"}
  ]'::jsonb,
  updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_user_agent_configs_user ON public.user_agent_configs(user_id);

-- =============================================================================
-- Row Level Security (Strict Tenant Isolation)
-- =============================================================================
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.progress_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proactive_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_agent_configs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.users, public.user_memories, public.user_goals, public.progress_logs, public.proactive_suggestions, public.chat_history, public.user_agent_configs FROM anon, public;

DROP POLICY IF EXISTS "service_role_all_users" ON public.users;
CREATE POLICY "service_role_all_users" ON public.users FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "users_own_profile" ON public.users;
CREATE POLICY "users_own_profile" ON public.users FOR SELECT TO authenticated USING (auth.uid() = id);

DROP POLICY IF EXISTS "service_role_all_memories" ON public.user_memories;
CREATE POLICY "service_role_all_memories" ON public.user_memories FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "users_own_memories" ON public.user_memories;
CREATE POLICY "users_own_memories" ON public.user_memories FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "service_role_all_goals" ON public.user_goals;
CREATE POLICY "service_role_all_goals" ON public.user_goals FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "users_own_goals" ON public.user_goals;
CREATE POLICY "users_own_goals" ON public.user_goals FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "service_role_all_logs" ON public.progress_logs;
CREATE POLICY "service_role_all_logs" ON public.progress_logs FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "users_own_logs" ON public.progress_logs;
CREATE POLICY "users_own_logs" ON public.progress_logs FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "service_role_all_suggestions" ON public.proactive_suggestions;
CREATE POLICY "service_role_all_suggestions" ON public.proactive_suggestions FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "users_own_suggestions" ON public.proactive_suggestions;
CREATE POLICY "users_own_suggestions" ON public.proactive_suggestions FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "service_role_all_chats" ON public.chat_history;
CREATE POLICY "service_role_all_chats" ON public.chat_history FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "users_own_chats" ON public.chat_history;
CREATE POLICY "users_own_chats" ON public.chat_history FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "service_role_all_user_configs" ON public.user_agent_configs;
CREATE POLICY "service_role_all_user_configs" ON public.user_agent_configs FOR ALL TO service_role USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "users_own_configs" ON public.user_agent_configs;
CREATE POLICY "users_own_configs" ON public.user_agent_configs FOR ALL TO authenticated USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Refresh PostgREST schema cache immediately
NOTIFY pgrst, 'reload schema';
