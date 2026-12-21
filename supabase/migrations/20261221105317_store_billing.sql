-- The mobile app sells through the store it was installed from: Apple In-App Purchase on iOS, Google
-- Play Billing on Android (RER-1227). The store's plan subscription fills the same columns the Stripe
-- webhook fills (subscription_status, trial_ends_at, current_period_end, ...), so the entitlement, the
-- teardown and the limits read one shape whoever bills the workspace. These columns say who bills the
-- plan, and tie the store's subscription back to its workspace.
--
-- billing_provider stays null until a workspace is billed by anyone, and is `stripe` for every
-- workspace that already has a Stripe subscription.
--
-- store_subscription_id is the store's stable id of the plan subscription: Apple's
-- originalTransactionId, Google's purchaseToken. store_account_token is the uuid the app hands to
-- every purchase (appAccountToken on iOS, obfuscatedAccountId on Android), which the store gives back
-- on every transaction and notification. store_environment is where the store answered from
-- (Production, Sandbox or Xcode for Apple, production or test for Google). store_product_id is the
-- product the store bills the plan as: the monthly or the yearly plan.
alter table public.workspaces
    add column if not exists billing_provider text,
    add column if not exists store_subscription_id text,
    add column if not exists store_account_token uuid,
    add column if not exists store_environment text,
    add column if not exists store_product_id text;

alter table public.workspaces drop constraint if exists workspaces_billing_provider_check;
alter table public.workspaces
    add constraint workspaces_billing_provider_check check (billing_provider in ('stripe', 'apple', 'google'));

create unique index if not exists workspaces_store_subscription_id_key
    on public.workspaces (store_subscription_id) where store_subscription_id is not null;

create unique index if not exists workspaces_store_account_token_key
    on public.workspaces (store_account_token) where store_account_token is not null;

-- The hourly sweep reads the store workspaces whose period is over or about to be.
create index if not exists workspaces_store_period_idx
    on public.workspaces (current_period_end) where billing_provider in ('apple', 'google');

-- The browser reads who bills the plan (the Billing page, the account's deletion); the store's ids
-- stay with the hub.
grant select (billing_provider) on table public.workspaces to anon, authenticated;

update public.workspaces
set billing_provider = 'stripe'
where billing_provider is null and stripe_subscription_id is not null and organization_id is null;

-- A store notification is handled once, like a Stripe event: Apple's notificationUUID, the Pub/Sub
-- messageId of a Google Play notification. The row is claimed before the handler runs and stamped
-- once it succeeded, so a redelivery of a handled notification is dropped and the retry of a failed
-- one runs again.
create table if not exists public.store_notifications (
    provider text not null check (provider in ('apple', 'google')),
    notification_id text not null,
    type text not null,
    claimed_at timestamptz not null default now(),
    processed_at timestamptz,
    payload jsonb,
    primary key (provider, notification_id)
);

create index if not exists store_notifications_unprocessed_idx
    on public.store_notifications (claimed_at) where processed_at is null;

-- Everything but the plan bought in a store: the options (an app's accounts, the machine, the
-- storage), which are subscriptions of their own groups, and the credit packs, which are consumables.
-- A workspace billed by Stripe buys them too. One row per purchase: purchase_id is the subscription's
-- stable id (Apple's originalTransactionId, Google's purchaseToken) or the consumable's transaction
-- id. An option's row follows its subscription (product_id moves with an upgrade, expires_at with a
-- renewal); a pack's credit is granted once through rerun_credit_purchases, keyed by the same id.
-- applied_at is stamped once what an option changes (the accounts of its app, the machine) is in
-- place: a reading the row already holds is applied again while applied_at lags behind updated_at.
create table if not exists public.store_purchases (
    id uuid primary key default gen_random_uuid(),
    workspace_id bigint not null references public.workspaces (id) on delete cascade,
    provider text not null check (provider in ('apple', 'google')),
    purchase_id text not null,
    product_id text not null,
    kind text not null check (kind in ('linkedin_slot', 'whatsapp_slot', 'slack_slot', 'machine', 'storage', 'credit')),
    environment text not null,
    expires_at timestamptz,
    cancel_at timestamptz,
    revoked_at timestamptz,
    applied_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    unique (provider, purchase_id)
);

create index if not exists store_purchases_workspace_id_idx on public.store_purchases (workspace_id);

-- The sweep reads the options whose period is over or about to be.
create index if not exists store_purchases_expires_at_idx
    on public.store_purchases (expires_at) where kind <> 'credit' and revoked_at is null;

alter table public.store_notifications enable row level security;
alter table public.store_purchases enable row level security;

-- Service role only: no policy but the two-step one, and none of the default grants Supabase hands to
-- new tables.
revoke all on table public.store_notifications from anon, authenticated;
revoke all on table public.store_purchases from anon, authenticated;
grant select, insert, update, delete on table public.store_notifications to service_role;
grant select, insert, update, delete on table public.store_purchases to service_role;

create policy two_step_required on public.store_notifications as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');

create policy two_step_required on public.store_purchases as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');
