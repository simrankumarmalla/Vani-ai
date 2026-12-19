-- =============================================================================
-- Vani AI - Supabase Row Level Security (RLS) Hardening Script
-- Run this inside your Supabase project's SQL Editor before production use.
--
-- Keeps all personal profile, memories, conversations, and study sessions
-- protected so anonymous/public clients cannot read or mutate another user's rows.
-- =============================================================================

-- 1. Enable Row Level Security on all Vani tables
ALTER TABLE IF EXISTS public.memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.partner_profile ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS public.study_sessions ENABLE ROW LEVEL SECURITY;

-- 2. Revoke blanket anonymous table privileges if not using public access
REVOKE ALL ON public.memories FROM anon;
REVOKE ALL ON public.conversations FROM anon;
REVOKE ALL ON public.partner_profile FROM anon;
REVOKE ALL ON public.study_sessions FROM anon;

-- 3. Drop permissive legacy policies if present
DROP POLICY IF EXISTS "Allow all for anon" ON public.memories;
DROP POLICY IF EXISTS "Allow all for anon" ON public.conversations;
DROP POLICY IF EXISTS "Allow all for anon" ON public.partner_profile;
DROP POLICY IF EXISTS "Allow all for anon" ON public.study_sessions;

-- 4. Authenticated / Service Role Policies (least privilege for single-owner backend)
-- NOTE: Your local Node.js backend uses SUPABASE_SERVICE_KEY / authenticated JWT
-- stored securely outside OneDrive in %LOCALAPPDATA%\VaniAI\.env.
-- Never embed SUPABASE_SERVICE_KEY in any frontend HTML/JS file.

CREATE POLICY "vani_owner_memories_all"
  ON public.memories
  FOR ALL
  TO authenticated, service_role
  USING (auth.role() IN ('authenticated', 'service_role'))
  WITH CHECK (auth.role() IN ('authenticated', 'service_role'));

CREATE POLICY "vani_owner_conversations_all"
  ON public.conversations
  FOR ALL
  TO authenticated, service_role
  USING (auth.role() IN ('authenticated', 'service_role'))
  WITH CHECK (auth.role() IN ('authenticated', 'service_role'));

CREATE POLICY "vani_owner_partner_profile_all"
  ON public.partner_profile
  FOR ALL
  TO authenticated, service_role
  USING (auth.role() IN ('authenticated', 'service_role'))
  WITH CHECK (auth.role() IN ('authenticated', 'service_role'));

CREATE POLICY "vani_owner_study_sessions_all"
  ON public.study_sessions
  FOR ALL
  TO authenticated, service_role
  USING (auth.role() IN ('authenticated', 'service_role'))
  WITH CHECK (auth.role() IN ('authenticated', 'service_role'));

-- Optional: If you store a plaintext legacy security_pin column in partner_profile, drop it:
-- ALTER TABLE IF EXISTS public.partner_profile DROP COLUMN IF EXISTS security_pin;

