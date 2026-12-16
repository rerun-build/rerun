-- Where a workspace's machine runs: the country of the host its box sits on. A region is an id of
-- Rerun Cloud's catalog ('de', 'ca'…), never a host name. On a host, the region it stands in; on a
-- workspace, the one chosen when an organization creates it: its machine is only ever taken there.
-- Null: no region (a self-hosted install, a host not placed yet, a workspace that chose none).
alter table public.engine_hosts
    add column if not exists region text constraint engine_hosts_region_check check (region ~ '^[a-z]{2}(-[a-z0-9]+)?$');

alter table public.workspaces
    add column if not exists region text constraint workspaces_region_check check (region ~ '^[a-z]{2}(-[a-z0-9]+)?$');
