-- A member's notification settings in one workspace: the scope, the run email, the toast and the sound,
-- and the rules of its coworkers and tasks (RER-939). Null until the member changes one there: the
-- account's `users.email_notification_prefs` applies until then, and keeps the account emails
-- (billing, product) for every workspace. Written by the hub alone
-- (apps/ui/app/api/_services/notification-prefs.service.ts).
alter table public.workspace_members add column if not exists notification_prefs jsonb;
