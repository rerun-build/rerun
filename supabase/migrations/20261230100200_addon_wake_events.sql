-- One setting for what wakes a coworker, the engine's trigger only follows it (RER-1894).

-- The level its mail had before it was switched off, given back when it is switched on again.
alter table public.agents add column if not exists email_level_when_on text;
alter table public.agents drop constraint if exists agents_email_level_when_on_value;
alter table public.agents add constraint agents_email_level_when_on_value check (email_level_when_on in ('open', 'strict'));

-- Slack and Telegram woke a coworker on everything written to it, with nothing stored: every event is
-- on for a coworker connected before each one could be switched off. Run again after the deploy, for
-- the ones connected in between by the hub that did not store them.
update public.app_connection_agents set wake_on_events = array['dm', 'mention', 'thread'] where app_slug = 'slack' and wake_on_events = '{}';
update public.app_connection_agents set wake_on_events = array['dm', 'mention', 'reply', 'command'] where app_slug = 'telegram' and wake_on_events = '{}';
