-- The yearly plan is offered to a person once, for life. Same list as 20260903090100_lifecycle_emails
-- plus `switch_to_yearly`.
drop index public.lifecycle_emails_once_per_user_idx;
create unique index lifecycle_emails_once_per_user_idx
    on public.lifecycle_emails (user_id, sequence_key)
    where sequence_key in ('onboarding_resume', 'agent_recommendations', 'creator_pitch', 'switch_to_yearly');
