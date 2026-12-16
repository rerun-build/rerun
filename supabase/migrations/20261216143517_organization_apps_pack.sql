-- An agency's own apps under its brand (RER-1254): the pack it pays for, where its setup stands, and
-- each app of the pack once Rerun's team builds and publishes it. The team keeps the steps and the apps
-- up to date by hand from the admin; nothing reads the stores.

-- `apps_pack`: what the organization pays for, null without a pack. `apps_pack_subscription_id`: its
-- yearly Stripe subscription, null when turned on by hand for an agency billed by hand.
-- `apps_pack_cancel_at`: the day a cancellation asked for ends it, null while it renews.
-- `apps_setup`: the setup steps done, each id with the moment it was.
alter table public.organizations add column if not exists apps_pack text check (apps_pack in ('mobile', 'desktop', 'pack'));
alter table public.organizations add column if not exists apps_pack_subscription_id text unique;
alter table public.organizations add column if not exists apps_pack_period_end timestamptz;
alter table public.organizations add column if not exists apps_pack_cancel_at timestamptz;
alter table public.organizations add column if not exists apps_setup jsonb not null default '{}'::jsonb;

create table if not exists public.organization_apps (
    organization_id uuid not null references public.organizations(id) on delete cascade,
    platform text not null check (platform in ('ios', 'android', 'mac', 'windows', 'linux')),
    status text not null default 'preparing' check (status in ('preparing', 'review', 'live')),
    version text check (version is null or char_length(version) between 1 and 40),
    -- The store listing of a phone app, the installer of a desktop one.
    url text check (url is null or url ~ '^https://'),
    updated_at timestamptz not null default now(),
    primary key (organization_id, platform)
);

alter table public.organization_apps enable row level security;
revoke all on table public.organization_apps from anon, authenticated;
grant all on table public.organization_apps to service_role;

create policy two_step_required on public.organization_apps as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');

-- The people of the organization's client workspaces who opened the mobile app (its own team left out):
-- ever, and over the last 7 days. The app's header names no brand, so this counts the person, not which
-- app they opened; under a white label only the agency's is offered.
create or replace function public.organization_app_usage(p_organization_id uuid)
returns table (installs bigint, active_7d bigint)
language sql
stable
security invoker
set search_path = ''
as $$
    select count(distinct d.user_id), count(distinct d.user_id) filter (where d.day >= current_date - 6)
    from public.app_build_days d
    where d.user_id in (
        select m.user_id
        from public.workspace_members m
        join public.workspaces w on w.id = m.workspace_id
        where w.organization_id = p_organization_id and not m.organization_staff
    )
$$;

revoke execute on function public.organization_app_usage(uuid) from public, anon, authenticated;
grant execute on function public.organization_app_usage(uuid) to service_role;
