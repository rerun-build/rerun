-- The two reminders before a trial's first charge go once per end date rather than once per workspace:
-- a trial pushed back (a getting-started day, the offer of its last day, the days of the cancel flow)
-- is reminded again before its new end. The sweep decides it (decide.ts, alreadySent) and runs one at
-- a time. Same list as 20261214140300_lifecycle_usage_review minus `trial_ending_2h` and `trial_ending_3d`.
drop index public.lifecycle_emails_once_per_workspace_idx;
create unique index lifecycle_emails_once_per_workspace_idx
    on public.lifecycle_emails (workspace_id, sequence_key)
    where sequence_key in ('team_invite', 'trial_started', 'trial_ended',
                           'subscription_ending_7d', 'subscription_ending_3d', 'subscription_ending_24h', 'connect_ai',
                           'founder_note', 'connect_tool', 'more_time', 'card_abandoned_1h', 'card_abandoned_24h',
                           'usage_review_3m', 'usage_review_6m', 'usage_review_9m', 'usage_review_12m');
