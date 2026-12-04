-- What held a paid account when it was disconnected (RER-734): its coworkers and their wake-ups, and on
-- WhatsApp who answers which sender. A number or a profile connected again in the same workspace gets
-- it back, then the column is emptied. Written and read by the hub alone, with the service role: no
-- grant to authenticated. Safe to push before the code that reads it.
alter table public.app_connections add column if not exists disconnected_setup jsonb;
