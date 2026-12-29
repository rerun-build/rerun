-- What a mail to a coworker's address may do (RER-1637). `open`: the members and the listed addresses
-- wake it, as before. `strict`: only the listed addresses, and the run it starts only reads and asks
-- before it acts. `off`: no mail wakes it. Written by the hub after its own access check, like the other
-- `email_*` columns: no signed-in client is granted it.
alter table public.agents add column if not exists email_level text not null default 'open';
alter table public.agents drop constraint if exists agents_email_level_value;
alter table public.agents add constraint agents_email_level_value check (email_level in ('open', 'strict', 'off'));

-- The admin's switch for the whole workspace, the Chief of Staff included: off, no address wakes anyone,
-- whatever each coworker is set to.
alter table public.workspaces add column if not exists coworker_mail_enabled boolean not null default true;
grant select (coworker_mail_enabled) on table public.workspaces to anon, authenticated;

-- An address a coworker was given a new one in place of (New address) is never given again, not even in
-- its own workspace: it was replaced because it reached people it should not. A deleted coworker's stays
-- free for its workspace, as before.
alter table public.retired_coworker_addresses add column if not exists replaced boolean not null default false;
