-- Each conversation that started or ended rewrote its coworker's row to copy a status every reader works
-- out from the conversations. `agents` is published: Realtime checked each of those writes against every
-- open tab of every workspace (RER-2168).
--
-- The column keeps the value it had. Setting it back to idle would be one more write per coworker, all at
-- once, which is the very load this removes.
set local lock_timeout = '5s';

drop trigger if exists trg_session_status_to_agent on public.sessions;
drop function if exists public.update_agent_status_from_sessions();

comment on column public.agents.status is 'Not kept in step since 20270102094600: what a coworker is doing is read from its sessions (computeAgentStatus, coworker_counts_by_status).';
