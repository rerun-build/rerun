-- Every insert into `sessions` and every write of a session's status rewrote the coworker's row, even
-- with the status it already had: `agents` is published, so each of those empty writes was one more
-- change for Realtime to hand to every tab of the workspace. The coworker's row is now written only
-- when its status changes. The status itself is worked out as before.
create or replace function public.update_agent_status_from_sessions()
 returns trigger
 language plpgsql
 set search_path to 'public'
as $function$
declare
  next_status agent_status;
begin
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
