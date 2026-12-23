-- The folders a Google Drive account of the Vault is held to (RER-1616): its coworkers read, write and
-- search only in them and under them. No row: the whole Drive. Kept by the hub, which enforces it in
-- the Composio proxy, rather than on the entry the box stores: a box not yet updated would drop a field
-- it does not know, and the account would reach the whole Drive again without anyone seeing it.
create table if not exists public.vault_drive_scopes (
    workspace_id integer not null references public.workspaces(id) on delete cascade,
    vault_item_id text not null,
    -- [{ "folderId": "...", "path": [{ "id": "...", "name": "..." }] }], never empty.
    folders jsonb not null check (jsonb_typeof(folders) = 'array' and jsonb_array_length(folders) > 0),
    updated_by uuid references public.users(id) on delete set null,
    updated_at timestamptz not null default now(),
    primary key (workspace_id, vault_item_id)
);

-- Written and read by the hub alone.
alter table public.vault_drive_scopes enable row level security;
revoke all on table public.vault_drive_scopes from anon, authenticated;
grant select, insert, update, delete on table public.vault_drive_scopes to service_role;

create policy two_step_required on public.vault_drive_scopes as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');
