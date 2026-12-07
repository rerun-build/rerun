-- Since 20261207100100 the coworker's row is written only when its status changes, so two sessions
-- of one coworker no longer queue on that row: one that starts working while another finishes could
-- read the row as already `working`, write nothing, and let the other one set it back to `idle`. The
-- row is now locked before the status is worked out, which queues them again without writing it: a
-- lock makes no new version of the row and nothing for Realtime.
--
-- The lock is the one an update of the status takes (`for no key update`). A plain `for update` also
-- waits on the foreign key check of a session being inserted, which holds the coworker's row for its
-- key: two sessions of one coworker written at the same moment then wait on each other, and Postgres
-- ends one of them as a deadlock.
create or replace function public.update_agent_status_from_sessions()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
declare
  next_status agent_status;
begin
  perform 1 from agents where id = new.agent_id for no key update;
  next_status := (
    case
      when exists (select 1 from sessions where agent_id = new.agent_id and status = 'working') then 'working'
      when exists (select 1 from sessions where agent_id = new.agent_id and status = 'error') then 'error'
      when exists (select 1 from sessions where agent_id = new.agent_id and status = 'waiting_human') then 'waiting_human'
      else 'idle'
    end
  )::agent_status;
  update agents set status = next_status where id = new.agent_id and status is distinct from next_status;
  return new;
end;
$function$;
