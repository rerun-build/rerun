-- When a row stopped being its coworker's General (Reset General): a message still sent to it by a
-- client that has not heard of the reset goes to the General of now instead of being refused.
alter table public.sessions add column if not exists general_reset_at timestamptz;
