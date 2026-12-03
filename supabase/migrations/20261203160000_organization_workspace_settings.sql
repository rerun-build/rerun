-- What an organization lets the client of each of its workspaces do (WorkspaceSettings in
-- packages/contracts/src/workspace-features.ts). Read by the hub, written by it alone: `workspaces` has
-- no policy that lets a member write a row, and `organizations` none that lets anyone read one.

-- What a new workspace of the organization starts with. Null: every feature open, as before.
alter table public.organizations add column if not exists workspace_defaults jsonb;

-- The settings of this workspace. Null: it follows the defaults of its organization.
alter table public.workspaces add column if not exists organization_settings jsonb;
