-- Who last put a box in line for an engine update, and when (RER-1442). A box waiting behind the others of
-- its host leaves nothing on its row until its run starts: its workspace is told its own update is on its
-- way, and nothing while a release goes through the fleet.
alter table public.engine_pool
    add column if not exists update_queued_at timestamptz,
    add column if not exists update_queued_by text check (update_queued_by in ('admin', 'workspace'));
