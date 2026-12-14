-- The account asks a trial owner for their number once, right after their first coworker: "Later"
-- (or closing the dialog) is kept here so it does not ask again. The getting-started list still
-- offers the number afterwards.
alter table public.user_phones add column if not exists prompt_dismissed_at timestamptz;
