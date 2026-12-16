-- The work tools backfilled by 20261214120100_getting_started_work_tool were connected long before the
-- step existed: marked as reported, like 20261008120000_getting_started_reported_at did for the rows
-- of its time, so the next board load does not send PostHog a completion dated today for each.
update public.workspace_getting_started set reported_at = done_at
where item = 'work_tool' and reported_at is null;
