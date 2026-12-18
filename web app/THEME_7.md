# Theme 7: Personal Assistant Agents — Specification & Architecture Mapping

> **Theme 7: Personal Assistant Agents**
> **Scenario-Based Challenge**
> Generic AI assistants forget who the user is and give the same advice to everyone. People need assistants that remember their goals, habits and preferences and help them over weeks, not just in one chat. Design a personal agent that builds a profile of the user over time, plans actions for them and adapts its suggestions as things change. Participants could focus on areas such as study coaching, career guidance, fitness, finance habits or daily productivity.
> **Theme-Specific Requirements**
> - Store long-term memory about the user (goals, preferences, past progress) in the database.
> - Use that memory to personalize plans and responses.
> - Let users view, edit and delete what the agent remembers.
> - Support proactive suggestions, such as daily plans or reminders, not only replies to questions.
> - Track progress over time and adjust the plan based on it.

---

## Full-Stack Implementation Mapping

| Theme 7 Requirement | Supabase Schema (`backend/supabase_schema.sql`) | Backend API & Logic (`backend/`) | Frontend UI (`frontend/`) |
| :--- | :--- | :--- | :--- |
| **1. Long-term user memory storage (goals, preferences, habits, facts, progress)** | `public.users`, `public.user_memories`, `public.user_goals`, `public.progress_logs` (all scoped by `user_id`) | `memory.js` (`createMemory`, `extractAndStoreUserMemories`, `listMemories`) + `brain.js` automatic durable memory extraction during chat/voice turns | Three-Dot Menu (`⋮`) -> **Memory & Goals** -> **Memories** tab |
| **2. Use memory to personalize plans & responses** | `user_memories` + `user_goals` + recent `progress_logs` + `chat_history` | `memory.getPersonalizedAgentContext(userId, query, mood)` injected implicitly into `brain.js` system instructions per user | Personalized Study Buddy & Caring Partner responses in chat & live voice |
| **3. View, edit & delete remembered items** | `public.user_memories` with `eq('user_id', req.user.id)` ownership checks | `GET /api/memories?category=...`, `POST /api/memories`, `PATCH /api/memories/:id`, `DELETE /api/memories/:id` | **Memory Manager** drawer inside Settings modal: category filters, search box, add note, inline edit, and delete |
| **4. Proactive suggestions (daily plans, reminders, adaptations)** | `public.proactive_suggestions` (`suggestion_type`: `daily_plan` \| `reminder` \| `adaptation`, `status`: `pending` \| `accepted` \| `dismissed`) | `GET /api/suggestions/proactive`, `POST /api/suggestions/:id/respond`, `memory.generateProactiveSuggestions(userId, timeOfDay)` | Compact proactive suggestion banner in chat + **Proactive Plans** tab in modal with **Accept Plan** / **Dismiss** buttons |
| **5. Track progress & adapt action plans over time** | `public.user_goals` (`progress_percent`, `current_plan`, `domain`, `target_date`) + `public.progress_logs` (`delta_percent`, `note`, `mood`) | `GET /api/goals`, `POST /api/goals`, `POST /api/goals/:id/progress` -> logs delta, clamps `0–100%`, invokes `brain.adaptGoalPlan()` to rewrite `current_plan` & emit adaptation suggestion, `DELETE /api/goals/:id` | **Goals & Progress** tab: domain selector, progress bars, inline **Log Progress** form, log history, and dynamically updated action plan |

---

## Multi-User Isolation & Security Guarantee

- Every API request passes `requireAuth` (`google-auth-library` ID token verification -> signed `HttpOnly` JWT session cookie bound to `users.id`).
- Unauthenticated calls to `/api/memories`, `/api/goals`, `/api/chat`, `/api/tts`, `/api/speak`, and `/api/suggestions/*` immediately return `401`.
- Every Supabase read, update, and delete filters strictly with `user_id=eq.${req.user.id}` (`user_id` ownership enforced both in API queries and Supabase RLS).
