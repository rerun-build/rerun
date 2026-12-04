-- When a conversation whose run stopped on a spent subscription, with no backup model to take over,
-- carries on by itself (the engine resumes it once the plan resets). Null when nothing is paused. The
-- hub writes it from the engine's notifications; the chat reads it through realtime, like `status`.
alter table public.sessions add column if not exists limit_resumes_at timestamptz;
