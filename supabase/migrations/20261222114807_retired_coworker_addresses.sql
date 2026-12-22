-- The address of a coworker that is deleted, alone or with its workspace, is never given to another
-- workspace (RER-1541): a mail is matched to its coworker by the part before the `@`, so whoever took it
-- would read what the first coworker's correspondents still send. The workspace that had it may take it
-- back. No foreign key: the row outlives the workspace.

create table if not exists public.retired_coworker_addresses (
    local_part text primary key,
    workspace_id bigint not null,
    retired_at timestamptz not null default now()
);

-- Read and written by the hub alone, with the service role.
alter table public.retired_coworker_addresses enable row level security;
revoke all on table public.retired_coworker_addresses from anon, authenticated;
grant all on table public.retired_coworker_addresses to service_role;

create policy two_step_required on public.retired_coworker_addresses as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');

create or replace function public.retire_coworker_address()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    insert into public.retired_coworker_addresses (local_part, workspace_id)
    values (old.email_local_part, old.workspace_id)
    on conflict (local_part) do update set workspace_id = excluded.workspace_id, retired_at = now();
    return old;
end;
$$;

revoke execute on function public.retire_coworker_address() from public, anon, authenticated;

drop trigger if exists agents_retire_coworker_address on public.agents;
create trigger agents_retire_coworker_address
    after delete on public.agents
    for each row
    when (old.email_local_part is not null)
    execute function public.retire_coworker_address();
