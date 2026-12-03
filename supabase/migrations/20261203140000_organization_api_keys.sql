-- The API of an organization (/api/organization/v1 and the MCP server /api/mcp/organization): the keys
-- its code or an AI agent calls it with, and what a workspace needs to be found and provisioned by it.

-- Only the hash of a key is kept: a dump of the table never yields one that works. Read and written by
-- the hub's service role alone.
create table public.organization_api_keys (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations(id) on delete cascade,
    name text not null check (char_length(btrim(name)) between 1 and 60),
    -- The first characters of the key, so the console can tell two keys apart.
    key_prefix text not null,
    key_hash text not null unique,
    -- `read` lists and reads; `write` also changes.
    access text not null check (access in ('read', 'write')),
    -- The person of the team whose rights the key carries (an owner or an admin of the organization).
    -- Their keys are revoked when they leave the team; the hub also refuses one whose author is gone.
    created_by uuid references public.users(id) on delete set null,
    created_at timestamptz not null default now(),
    expires_at timestamptz,
    revoked_at timestamptz,
    last_used_at timestamptz
);

create index organization_api_keys_organization_idx on public.organization_api_keys (organization_id, created_at desc);

alter table public.organization_api_keys enable row level security;
revoke all on table public.organization_api_keys from anon, authenticated;
grant all on table public.organization_api_keys to service_role;

create policy two_step_required on public.organization_api_keys as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');

-- The partner's own id for its client, unique within the organization: creating a workspace again with
-- the same one answers the workspace already made.
alter table public.workspaces add column if not exists external_id text check (external_id is null or char_length(external_id) between 1 and 200);

create unique index if not exists workspaces_organization_external_id_idx on public.workspaces (organization_id, external_id) where external_id is not null;

-- Where the provisioning of a workspace the API created with Boxes and coworkers stands, step by step
-- (WorkspaceSetup in packages/contracts/src/organization-api.ts). Null for any other workspace.
alter table public.workspaces add column if not exists organization_setup jsonb;

-- A webhook of the organization: it hears the events of every workspace the organization runs, and
-- those of the organization itself (`workspace.ready`, `workspace.setup_failed`). An endpoint belongs
-- to a workspace or to an organization, never both; its deliveries and events keep their workspace.
alter table public.webhook_endpoints alter column workspace_id drop not null;
alter table public.webhook_endpoints add column if not exists organization_id uuid references public.organizations(id) on delete cascade;
alter table public.webhook_endpoints add constraint webhook_endpoints_one_owner check ((workspace_id is null) <> (organization_id is null));
create index if not exists webhook_endpoints_organization_idx on public.webhook_endpoints (organization_id) where enabled and organization_id is not null;
