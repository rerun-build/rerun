-- A paying workspace that pauses instead of leaving (the cancel flow, RER-1079): it runs to the end of
-- the period already paid (`pause_starts_at`), its machine is archived for the pause, and it comes back
-- on its own at `pause_ends_at`, when Stripe bills again. Both null when no pause is set. Written by the
-- claim and kept in step with the subscription's `pause_collection` by the Stripe webhook.
alter table public.workspaces add column if not exists pause_starts_at timestamptz;
alter table public.workspaces add column if not exists pause_ends_at timestamptz;

-- The board reads them to say until when the workspace sleeps.
grant select (pause_starts_at, pause_ends_at) on table public.workspaces to anon, authenticated;
