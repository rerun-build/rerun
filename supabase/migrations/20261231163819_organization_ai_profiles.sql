-- AI profiles (RER-2021): the levels the coworkers of a client pick from, each with its model and what pays for
-- it (the Rerun credits, or one of the organization's OpenRouter keys), written once under a name and given to as
-- many clients as the organization likes. One is the default, which a client with no profile follows.
-- Nothing is copied here: an organization with no profile yet runs on `organizations.model_*` as before, and its
-- first key and profile are written from them by the hub when it opens them (`ensureAiState`). The hub then keeps
-- those columns up to date with the default, for a hub of the version before.

create table if not exists public.organization_model_keys (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    name text not null check (nullif(btrim(name), '') is not null and char_length(name) <= 40),
    -- Sealed by the hub, which alone opens it. The console only ever gets its last 4 characters.
    key_sealed text not null,
    key_hint text not null,
    -- Why OpenRouter refused it on its last call, null while it works.
    key_error text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create unique index if not exists organization_model_keys_name_idx on public.organization_model_keys (organization_id, lower(name));

create table if not exists public.organization_ai_profiles (
    id uuid primary key default gen_random_uuid(),
    organization_id uuid not null references public.organizations (id) on delete cascade,
    name text not null check (nullif(btrim(name), '') is not null and char_length(name) <= 40),
    -- AiLevel[] (packages/contracts/src/organization-ai-profiles.ts).
    levels jsonb not null default '[]'::jsonb check (jsonb_typeof(levels) = 'array'),
    is_default boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create unique index if not exists organization_ai_profiles_default_idx on public.organization_ai_profiles (organization_id) where is_default;
create unique index if not exists organization_ai_profiles_name_idx on public.organization_ai_profiles (organization_id, lower(name));

alter table public.organization_model_keys enable row level security;
revoke all on public.organization_model_keys from anon, authenticated;
grant all on public.organization_model_keys to service_role;

drop policy if exists two_step_required on public.organization_model_keys;
create policy two_step_required on public.organization_model_keys as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');

alter table public.organization_ai_profiles enable row level security;
revoke all on public.organization_ai_profiles from anon, authenticated;
grant all on public.organization_ai_profiles to service_role;

drop policy if exists two_step_required on public.organization_ai_profiles;
create policy two_step_required on public.organization_ai_profiles as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');

-- Null: the client follows the default. Its own `organization_settings.models` narrow the levels it is given,
-- and its own `model_key_sealed` pays for all of them.
alter table public.workspaces add column if not exists ai_profile_id uuid references public.organization_ai_profiles (id) on delete set null;
create index if not exists workspaces_ai_profile_idx on public.workspaces (ai_profile_id) where ai_profile_id is not null;

-- Another profile becomes the one new clients get. The clients that followed the old default stay on it:
-- a change of default never changes the models, nor the payer, of a client that exists.
create or replace function public.make_ai_profile_default(p_organization_id uuid, p_profile_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
declare
    v_previous uuid;
begin
    perform 1 from public.organizations where id = p_organization_id for update;
    perform 1 from public.organization_ai_profiles where id = p_profile_id and organization_id = p_organization_id;
    if not found then
        raise exception 'AI profile not found' using errcode = 'P0002';
    end if;
    select id into v_previous from public.organization_ai_profiles where organization_id = p_organization_id and is_default;
    if v_previous = p_profile_id then
        return;
    end if;
    if v_previous is not null then
        update public.workspaces set ai_profile_id = v_previous where organization_id = p_organization_id and ai_profile_id is null;
        update public.organization_ai_profiles set is_default = false, updated_at = now() where id = v_previous;
    end if;
    update public.organization_ai_profiles set is_default = true, updated_at = now() where id = p_profile_id;
end;
$$;
revoke all on function public.make_ai_profile_default(uuid, uuid) from public, anon, authenticated;
grant execute on function public.make_ai_profile_default(uuid, uuid) to service_role;
