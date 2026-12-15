-- What one coworker reads and does on a WhatsApp number (RER-1062), on the line that gives it the
-- number: the only chats it may read (null = every chat but the hidden ones), the keywords and kinds
-- of message that wake it (empty = any), and whether it may send. Only the chats it was given one by
-- one send their messages to it; hiding a few from every chat leaves the others, new ones included.
-- The hub applies them before waking the coworker and on every tool call. Safe to push before the
-- code that reads it: the defaults change nothing.

alter table public.app_connection_agents add column if not exists allowed_chats text[];
alter table public.app_connection_agents add column if not exists wake_keywords text[] not null default '{}';
alter table public.app_connection_agents add column if not exists wake_types text[] not null default '{}';
alter table public.app_connection_agents add column if not exists read_only boolean not null default false;
alter table public.app_connection_agents add column if not exists hidden_chats text[] not null default '{}';

alter table public.app_connection_agents drop constraint if exists app_connection_agents_allowed_chats_check;
alter table public.app_connection_agents
    add constraint app_connection_agents_allowed_chats_check check (allowed_chats is null or cardinality(allowed_chats) <= 500);
alter table public.app_connection_agents drop constraint if exists app_connection_agents_hidden_chats_check;
alter table public.app_connection_agents
    add constraint app_connection_agents_hidden_chats_check check (cardinality(hidden_chats) <= 500 and (allowed_chats is null or cardinality(hidden_chats) = 0));
alter table public.app_connection_agents drop constraint if exists app_connection_agents_wake_keywords_check;
alter table public.app_connection_agents
    add constraint app_connection_agents_wake_keywords_check check (cardinality(wake_keywords) <= 20);
alter table public.app_connection_agents drop constraint if exists app_connection_agents_wake_types_check;
alter table public.app_connection_agents
    add constraint app_connection_agents_wake_types_check check (wake_types <@ array['text', 'voice', 'document', 'image']::text[]);

grant select (allowed_chats, hidden_chats, wake_keywords, wake_types, read_only) on table public.app_connection_agents to authenticated;
