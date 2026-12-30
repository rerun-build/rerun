-- The restart a workspace asked for its machine (RER-1870): when, and whether it cuts the work in progress
-- (`now`) or waits for its end (`idle`). Kept on the row, so the wait outlives the tab it was asked from
-- and shows to every admin. Emptied once the machine restarted, or when someone cancels.
alter table public.engine_pool
    add column if not exists restart_asked_at timestamptz,
    add column if not exists restart_mode text check (restart_mode in ('now', 'idle'));
