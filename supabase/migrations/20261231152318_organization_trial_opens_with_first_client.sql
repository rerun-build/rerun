-- An agency opens its organization without a card: its free trial starts later, with its first client.
-- Until then the organization has no subscription and holds no client (`max_workspaces` 0, written by the
-- hub). What the sign-up asks is kept with it, and so is the domain step an agency put off.
alter table public.organizations
    add column if not exists org_kind text check (org_kind in ('agency', 'freelancer', 'consultant', 'other')),
    add column if not exists org_source text check (org_source in ('reddit', 'youtube', 'x', 'linkedin', 'tiktok', 'meta', 'ai', 'appsumo', 'referral', 'other', 'existing_account')),
    add column if not exists org_source_detail text check (char_length(org_source_detail) <= 200),
    add column if not exists domain_step_skipped_at timestamptz;

comment on column public.organizations.org_kind is 'What its founder said it is at sign-up. Null for an organization opened before that question.';
comment on column public.organizations.org_source is 'Where its founder said they found Rerun.';
comment on column public.organizations.domain_step_skipped_at is 'When its team put the domain step of Getting started off.';

-- The client an agency filled in before its card, created once the trial started: kept here so a card that
-- leaves the page for its bank, or a closed tab, never loses it. Cleared when the client exists. A card that
-- already had its trial is remembered: the reminders of a trial not started would promise it another one.
-- `checkout_session_id` is the checkout that client is paid in, the one a new checkout closes.
alter table public.organization_checkout_starts
    add column if not exists organization_id uuid references public.organizations(id) on delete cascade,
    add column if not exists client jsonb,
    add column if not exists checkout_session_id text,
    add column if not exists trial_refused_at timestamptz;

create index if not exists organization_checkout_starts_organization_id_idx on public.organization_checkout_starts (organization_id);
