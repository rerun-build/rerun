-- The email of the trial's calendar that asks for an AI goes once per workspace, like the other trial
-- emails: it joins their partial unique index, or a retry could send it twice. Same list as
-- 20260925150000_trial_final_notice plus `connect_ai`.
drop index public.lifecycle_emails_once_per_workspace_idx;
create unique index lifecycle_emails_once_per_workspace_idx
    on public.lifecycle_emails (workspace_id, sequence_key)
    where sequence_key in ('team_invite', 'trial_started', 'trial_ended', 'trial_ending_2h', 'trial_ending_3d',
                           'subscription_ending_7d', 'subscription_ending_3d', 'subscription_ending_24h', 'connect_ai');
