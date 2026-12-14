-- The fourth-day email that asks for a work tool goes once per workspace, like the other trial emails.
-- Same list as 20261214120400_lifecycle_founder_note plus `connect_tool`.
drop index public.lifecycle_emails_once_per_workspace_idx;
create unique index lifecycle_emails_once_per_workspace_idx
    on public.lifecycle_emails (workspace_id, sequence_key)
    where sequence_key in ('team_invite', 'trial_started', 'trial_ended', 'trial_ending_2h', 'trial_ending_3d',
                           'subscription_ending_7d', 'subscription_ending_3d', 'subscription_ending_24h', 'connect_ai',
                           'founder_note', 'connect_tool');
