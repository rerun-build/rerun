-- The last time a person opened the payment of a new organization, with the name and the number of
-- client workspaces they chose: the reminders an hour and a day later read it (RER-1269). One row per
-- person, moved forward by every new attempt. A Stripe session lives 24 hours, so its expiry comes too
-- late for the first reminder.
create table if not exists public.organization_checkout_starts (
    user_id uuid primary key references public.users(id) on delete cascade,
    name text not null,
    workspaces integer not null,
    started_at timestamptz not null default now()
);

create index if not exists organization_checkout_starts_started_at_idx on public.organization_checkout_starts (started_at);

-- Written and read by the hub alone, with the service role.
alter table public.organization_checkout_starts enable row level security;
revoke all on table public.organization_checkout_starts from anon, authenticated;
grant select, insert, update, delete on table public.organization_checkout_starts to service_role;

create policy two_step_required on public.organization_checkout_starts as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');

-- The two reminders go once per person. Same list as 20261214140500_lifecycle_trustpilot plus the two
-- `organization_checkout_*` keys.
drop index public.lifecycle_emails_once_per_user_idx;
create unique index lifecycle_emails_once_per_user_idx
    on public.lifecycle_emails (user_id, sequence_key)
    where sequence_key in ('onboarding_resume', 'agent_recommendations', 'creator_pitch', 'switch_to_yearly', 'referral_invite',
                           'agency_white_label', 'agency_white_label_followup', 'agency_cancelled', 'trustpilot_invite',
                           'organization_checkout_1h', 'organization_checkout_24h');
