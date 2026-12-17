-- What the browser of a person showed the day their account was born, kept so the conversions the
-- server reports later (a trial, a payment, seen by the Stripe webhook without any browser) can be
-- matched to the ad they came from: Meta's `_fbp` and `_fbc` cookies, their IP and user agent.
-- No row: the account was born before this table, or its visitor refused the cookies. Nothing is
-- then reported for it.
create table if not exists public.ad_click_contexts (
    user_id uuid primary key references public.users(id) on delete cascade,
    fbp text,
    fbc text,
    client_ip text,
    user_agent text,
    captured_at timestamptz not null default now()
);

-- Written and read by the hub alone, with the service role.
alter table public.ad_click_contexts enable row level security;
revoke all on table public.ad_click_contexts from anon, authenticated;
grant select, insert, update, delete on table public.ad_click_contexts to service_role;

create policy two_step_required on public.ad_click_contexts as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');
