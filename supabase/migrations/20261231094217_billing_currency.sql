-- The currency Stripe bills in, written from the subscription. What shows a price without asking Stripe
-- (an email, a banner, an app slot) reads it here.
alter table public.workspaces
    add column if not exists billing_currency text not null default 'usd' check (billing_currency in ('usd', 'eur'));

alter table public.organizations
    add column if not exists billing_currency text not null default 'usd' check (billing_currency in ('usd', 'eur'));

grant select (billing_currency) on table public.workspaces to anon, authenticated;
