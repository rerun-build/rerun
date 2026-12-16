-- Every way a trial gets more days reads its end on Stripe and writes it back moved: two of them at
-- once (two tabs syncing the getting-started list, the last-day offer, the cancel flow) would both
-- read the same end and add one extension instead of two. The one running holds this lease for a few
-- seconds; the other leaves its days for the next attempt. Written by the hub alone.
alter table public.workspaces add column if not exists trial_extending_until timestamptz;
