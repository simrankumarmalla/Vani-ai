-- =============================================================================
-- Vani AI Cloud Schema (Theme 7: Personal Assistant Agents + Google OAuth)
-- Execute in Supabase SQL Editor before deploying Render backend.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Authenticated Google Users
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  google_sub TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  name TEXT DEFAULT '',
  avatar_url TEXT DEFAULT '',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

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

-- 6. Cross-Session Chat History (per user_id & mood)
CREATE TABLE IF NOT EXISTS public.chat_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  mood TEXT NOT NULL DEFAULT 'study' CHECK (mood IN ('study', 'partner')),
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_chat_history_user_mood ON public.chat_history(user_id, mood, created_at DESC);

-- =============================================================================
-- Row Level Security (Strict Tenant Isolation)
-- =============================================================================
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_goals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.progress_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.proactive_suggestions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_history ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.users, public.user_memories, public.user_goals, public.progress_logs, public.proactive_suggestions, public.chat_history FROM anon;

CREATE POLICY "service_role_all_users" ON public.users FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_all_memories" ON public.user_memories FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_all_goals" ON public.user_goals FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_all_logs" ON public.progress_logs FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_all_suggestions" ON public.proactive_suggestions FOR ALL TO service_role USING (true) WITH CHECK (true);
CREATE POLICY "service_role_all_chats" ON public.chat_history FOR ALL TO service_role USING (true) WITH CHECK (true);
