-- The workspaces a phone rings for (RER-840). Null is every workspace of its account: the tokens saved
-- before, the builds that predate this column and the browsers subscribed to Web Push. The app turns
-- push on and off one workspace at a time, which writes the list.
alter table public.device_tokens add column if not exists workspace_ids bigint[];
