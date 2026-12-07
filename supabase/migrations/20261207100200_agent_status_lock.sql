-- Since 20261207100100 the coworker's row is written only when its status changes, so two sessions
-- of one coworker no longer queue on that row: one that starts working while another finishes could
-- read the row as already `working`, write nothing, and let the other one set it back to `idle`. The
-- row is now locked before the status is worked out, which queues them again without writing it: a
-- lock makes no new version of the row and nothing for Realtime.
create or replace function public.update_agent_status_from_sessions()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
declare
  next_status agent_status;
begin
  perform 1 from agents where id = new.agent_id for update;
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
