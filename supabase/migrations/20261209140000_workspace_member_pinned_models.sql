-- The models a member pinned at the top of every model picker in one workspace, in the order they were
-- pinned: `[{ connectionId, model }]`. Written by the hub alone after it checked the caller is that
-- member (apps/ui/app/api/_services/model-pins.service.ts), read by the web and the mobile app alike.
alter table public.workspace_members add column if not exists pinned_models jsonb not null default '[]'::jsonb;

alter table public.workspace_members drop constraint if exists workspace_members_pinned_models_is_array;
alter table public.workspace_members add constraint workspace_members_pinned_models_is_array check (jsonb_typeof(pinned_models) = 'array');
