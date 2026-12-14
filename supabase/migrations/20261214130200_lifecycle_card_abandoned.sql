-- The two emails to someone who stopped on the card screen of the trial go once per workspace each.
-- Same list as 20261214130100_trial_more_time plus `card_abandoned_1h` and `card_abandoned_24h`.
drop index public.lifecycle_emails_once_per_workspace_idx;
create unique index lifecycle_emails_once_per_workspace_idx
    on public.lifecycle_emails (workspace_id, sequence_key)
    where sequence_key in ('team_invite', 'trial_started', 'trial_ended', 'trial_ending_2h', 'trial_ending_3d',
                           'subscription_ending_7d', 'subscription_ending_3d', 'subscription_ending_24h', 'connect_ai',
                           'founder_note', 'connect_tool', 'more_time', 'card_abandoned_1h', 'card_abandoned_24h');
