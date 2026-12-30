-- Slack and Telegram come with every plan: no slot, no trial, nothing to pause for a payment.
-- Runs before the deploy, so the release replays both updates once the new code serves.
update public.app_connections
set status = 'connected', pause_reason = null, paused_until = null, updated_at = now()
where app_slug in ('slack', 'telegram') and status = 'paused' and pause_reason in ('slots', 'trial_payment_failed');

update public.workspace_apps
set trial_settled_at = now(), updated_at = now()
where app_slug in ('slack', 'telegram') and trial_ends_at is not null and trial_settled_at is null;
