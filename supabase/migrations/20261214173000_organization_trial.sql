-- The free trial of the white label (RER-1149): a new organization runs TRIAL_DAYS on one workspace
-- before Stripe bills the workspaces it chose. Read and written by the service role alone, like the
-- rest of its billing.
alter table public.organizations
    -- When its trial ends or ended. Never set back to null: an organization with one has had its trial.
    add column if not exists trial_ends_at timestamptz,
    -- When its first invoice after the trial was paid. Null on a trial never paid, which is deleted 30
    -- days after it ended instead of 90.
    add column if not exists trial_converted_at timestamptz,
    -- The fingerprint of the card the trial was opened with: one trial per card.
    add column if not exists trial_card_fingerprint text,
    -- When its owners were reminded that the trial ends tomorrow, so the sweep tells them once.
    add column if not exists trial_reminder_sent_at timestamptz;

create index if not exists organizations_trial_card_fingerprint_idx on public.organizations (trial_card_fingerprint) where trial_card_fingerprint is not null;
