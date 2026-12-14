-- The Trustpilot invitation goes to a person once, for life. Same list as
-- 20261214140400_lifecycle_agency plus `trustpilot_invite`.
drop index public.lifecycle_emails_once_per_user_idx;
create unique index lifecycle_emails_once_per_user_idx
    on public.lifecycle_emails (user_id, sequence_key)
    where sequence_key in ('onboarding_resume', 'agent_recommendations', 'creator_pitch', 'switch_to_yearly', 'referral_invite',
                           'agency_white_label', 'agency_white_label_followup', 'agency_cancelled', 'trustpilot_invite');
