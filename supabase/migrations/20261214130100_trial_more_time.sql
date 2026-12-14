-- The offer of a trial's last day (three more days, once per workspace), stamped when it is taken:
-- the stamp is the claim, written before Stripe moves the end of the trial.
alter table public.workspaces add column if not exists trial_more_time_at timestamptz;
grant select (trial_more_time_at) on public.workspaces to authenticated;

-- Its email goes once per workspace, like the other trial emails. Same list as
-- 20261214120500_lifecycle_connect_tool plus `more_time`.
drop index public.lifecycle_emails_once_per_workspace_idx;
create unique index lifecycle_emails_once_per_workspace_idx
    on public.lifecycle_emails (workspace_id, sequence_key)
    where sequence_key in ('team_invite', 'trial_started', 'trial_ended', 'trial_ending_2h', 'trial_ending_3d',
                           'subscription_ending_7d', 'subscription_ending_3d', 'subscription_ending_24h', 'connect_ai',
                           'founder_note', 'connect_tool', 'more_time');
