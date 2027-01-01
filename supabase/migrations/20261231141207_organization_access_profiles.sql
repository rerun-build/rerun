-- Access profiles (RER-2021): what the clients of an organization may use, written once under a name and
-- given to as many of them as it likes. An organization has one default, which a client with no profile
-- follows. `organizations.workspace_defaults` keeps the settings of that default: the help center and a hub
-- of the version before read it there. An organization with no profile yet follows it as before: its first
-- profile is written from it by the hub (`ensureAccessProfiles`), so nothing is copied here.

create table if not exists public.organization_access_profiles (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    name text not null check (nullif(btrim(name), '') is not null and char_length(name) <= 40),
    -- WorkspaceSettings (packages/contracts/src/workspace-features.ts), as `workspace_defaults` holds them.
    settings jsonb not null default '{}'::jsonb,
    is_default boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create unique index if not exists organization_access_profiles_default_idx on public.organization_access_profiles (organization_id) where is_default;
create unique index if not exists organization_access_profiles_name_idx on public.organization_access_profiles (organization_id, lower(name));

alter table public.organization_access_profiles enable row level security;
revoke all on public.organization_access_profiles from anon, authenticated;
grant all on public.organization_access_profiles to service_role;

drop policy if exists two_step_required on public.organization_access_profiles;
create policy two_step_required on public.organization_access_profiles as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');

-- Null: the client follows the default. Its own `organization_settings.features` come before either.
alter table public.workspaces add column if not exists access_profile_id uuid references public.organization_access_profiles (id) on delete set null;
create index if not exists workspaces_access_profile_idx on public.workspaces (access_profile_id) where access_profile_id is not null;

create or replace function public.mirror_default_access_profile()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
    update public.organizations set workspace_defaults = new.settings where id = new.organization_id and workspace_defaults is distinct from new.settings;
    return null;
end;
$$;
revoke all on function public.mirror_default_access_profile() from public, anon, authenticated;

drop trigger if exists organization_access_profiles_mirror on public.organization_access_profiles;
create trigger organization_access_profiles_mirror
    after insert or update of settings, is_default on public.organization_access_profiles
    for each row when (new.is_default)
    execute function public.mirror_default_access_profile();

-- Another profile becomes the one new clients get. The clients that followed the old default stay on it:
-- a change of default never changes what a client has today.
create or replace function public.make_access_profile_default(p_organization_id uuid, p_profile_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
    v_previous uuid;
begin
    perform 1 from public.organizations where id = p_organization_id for update;
    perform 1 from public.organization_access_profiles where id = p_profile_id and organization_id = p_organization_id;
    if not found then
        raise exception 'access profile not found' using errcode = 'P0002';
    end if;
    select id into v_previous from public.organization_access_profiles where organization_id = p_organization_id and is_default;
    if v_previous = p_profile_id then
        return;
    end if;
    if v_previous is not null then
        update public.workspaces set access_profile_id = v_previous where organization_id = p_organization_id and access_profile_id is null;
        update public.organization_access_profiles set is_default = false, updated_at = now() where id = v_previous;
    end if;
    update public.organization_access_profiles set is_default = true, updated_at = now() where id = p_profile_id;
end;
$$;
revoke all on function public.make_access_profile_default(uuid, uuid) from public, anon, authenticated;
grant execute on function public.make_access_profile_default(uuid, uuid) to service_role;
