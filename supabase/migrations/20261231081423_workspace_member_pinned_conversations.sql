-- The conversations a member pinned at the top of the conversations list in one workspace, in the order
-- they were pinned: the id of a conversation, or `general:<coworker id>` for a coworker's General, so the
-- pin outlives a reset of it. Written by the hub alone after it checked the caller is that member
-- (apps/ui/app/api/_services/conversation-pins.service.ts), read by the web and the mobile app alike.
alter table public.workspace_members add column if not exists pinned_conversations text[] not null default '{}'::text[];
