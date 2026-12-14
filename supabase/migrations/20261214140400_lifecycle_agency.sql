-- When the cancellation of a subscription was asked for: Stripe's `canceled_at` of a subscription set
-- to end, written by the webhook beside `subscription_cancel_at` and cleared with it. The email to an
-- agency that cancels goes three days after the request.
alter table public.workspaces add column if not exists subscription_cancel_requested_at timestamptz;

grant select (subscription_cancel_requested_at) on table public.workspaces to anon, authenticated;

-- The three emails to an agency go once per person each. Same list as
-- 20261214140200_lifecycle_referral_invite plus the three `agency_*` keys.
drop index public.lifecycle_emails_once_per_user_idx;
create unique index lifecycle_emails_once_per_user_idx
    on public.lifecycle_emails (user_id, sequence_key)
    where sequence_key in ('onboarding_resume', 'agent_recommendations', 'creator_pitch', 'switch_to_yearly', 'referral_invite',
                           'agency_white_label', 'agency_white_label_followup', 'agency_cancelled');
