-- Marking a conversation read (a heads-up, a request set aside, an error cleared) is not activity: the
-- line under a coworker (`coworker_previews`) and every list of conversations sort on `updated_at`, so a
-- thread read two weeks late came back as the coworker's latest conversation (RER-1565). A status set
-- back to idle from one that waits on someone, with nothing else changed, keeps the date; any other
-- write still moves it. A real answer goes through `working`, so it moves it too.
create or replace function public.sessions_touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
    if new.status = 'idle'
       and old.status in ('error', 'waiting_human', 'awaiting_question', 'awaiting_approval', 'awaiting_connector', 'awaiting_ack')
       and (to_jsonb(new) - 'status' - 'updated_at') = (to_jsonb(old) - 'status' - 'updated_at') then
        new.updated_at := old.updated_at;
    else
        new.updated_at := now();
    end if;
    return new;
end;
$$;

drop trigger if exists sessions_updated_at on public.sessions;
create trigger sessions_updated_at before update on public.sessions
    for each row execute function public.sessions_touch_updated_at();
