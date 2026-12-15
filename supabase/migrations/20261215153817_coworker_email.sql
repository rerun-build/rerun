-- Each coworker's own email address (RER-1173): `<local part>@<COWORKER_EMAIL_DOMAIN>`, written the
-- first time it is read and kept through a rename. Who may write to it without asking is its own
-- setting. The engine trigger a mail fires is the hub's alone: its token is never read by a browser.

alter table public.agents add column if not exists email_local_part text;
alter table public.agents add column if not exists email_allowed_senders text[] not null default '{}';
alter table public.agents add column if not exists email_unknown_senders text not null default 'ask';
alter table public.agents add column if not exists email_trigger_slug text;
alter table public.agents add column if not exists email_trigger_token text;

alter table public.agents drop constraint if exists agents_email_local_part_format;
alter table public.agents add constraint agents_email_local_part_format check (email_local_part is null or email_local_part ~ '^[a-z0-9][a-z0-9.-]{0,62}$');
alter table public.agents drop constraint if exists agents_email_unknown_senders_value;
alter table public.agents add constraint agents_email_unknown_senders_value check (email_unknown_senders in ('ask', 'ignore'));
alter table public.agents drop constraint if exists agents_email_allowed_senders_count;
alter table public.agents add constraint agents_email_allowed_senders_count check (cardinality(email_allowed_senders) <= 50);

create unique index if not exists agents_email_local_part_key on public.agents (email_local_part) where email_local_part is not null;

-- A column the browser must not read is hidden by column privileges: the table's select goes, every
-- other column is granted back. The settings are written by the hub after its own access check, so
-- no signed-in client inserts nor updates an `email_*` column: a row created with `admin` as its
-- address would receive that mail.
revoke select, insert, update on table public.agents from anon, authenticated;
grant select (id, workspace_id, space_id, kind, name, handle, description, template_id, status, col, row, look, sidebar_order, engine_agent_id, disabled_at, disabled_reason, disabled_schedule_slugs, created_at, email_local_part, email_allowed_senders, email_unknown_senders) on table public.agents to authenticated;
grant insert (id, workspace_id, space_id, kind, name, handle, description, template_id, status, col, row, look, sidebar_order, engine_agent_id, disabled_at, disabled_reason, disabled_schedule_slugs, created_at) on table public.agents to authenticated;
grant update (space_id, name, handle, description, template_id, status, col, row, look, sidebar_order, engine_agent_id, disabled_at, disabled_reason, disabled_schedule_slugs) on table public.agents to authenticated;
