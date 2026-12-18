-- Where the AI Rerun pays for runs, and what of a workspace it may read (RER-1364): `{ region, helpers }`,
-- the OpenRouter route (`global`, `eu`, `us`) and, by feature, whether the decision model reads the
-- workspace's content for it (`screen`, `routing`, `checkins`, `industry`, `ideas`).
-- On a workspace: its own choice. Null: it follows its organization's default, or Rerun's (global, all on).
-- On an organization: the default of its workspaces, plus `workspacesMayChange` (may their admins change it).
-- No grant to `authenticated`: the hub alone reads them, with the service role.
alter table public.workspaces
    add column if not exists ai_data jsonb;

alter table public.organizations
    add column if not exists ai_data jsonb;
