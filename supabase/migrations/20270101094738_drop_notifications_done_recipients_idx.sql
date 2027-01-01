-- Since 20261230110000, `unseen_runs` walks the finished runs of a workspace from the newest and tests the
-- recipient on each row: nothing scans this index any more, and every finished run still paid for its upkeep.
drop index if exists public.notifications_done_recipients_idx;
