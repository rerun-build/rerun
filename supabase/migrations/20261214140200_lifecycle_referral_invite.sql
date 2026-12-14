-- The referral link is emailed to a person once, for life. Same list as
-- 20261214140100_lifecycle_switch_to_yearly plus `referral_invite`.
drop index public.lifecycle_emails_once_per_user_idx;
create unique index lifecycle_emails_once_per_user_idx
    on public.lifecycle_emails (user_id, sequence_key)
    where sequence_key in ('onboarding_resume', 'agent_recommendations', 'creator_pitch', 'switch_to_yearly', 'referral_invite');
