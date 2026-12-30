-- « Mark as unread » on a conversation (RER-1913). `unseen_runs` only knows runs finished less than 14
-- days ago, and a read can only move forward: a mark set by hand is a date of its own.
alter table public.session_reads add column marked_unread_at timestamptz;

create index session_reads_marked_unread_idx on public.session_reads (user_id) where marked_unread_at is not null;

-- Reading erases the mark, and every read goes through here: a write that says nothing of
-- `marked_unread_at` (an upsert leaves the value the row had) is a read. A new value sets the mark, on
-- the server's clock: `clock_timestamp()`, as an upsert stamps its row here twice, and a second mark set
-- in the same transaction would equal the first with `now()` and pass for a read.
create or replace function public.session_reads_stamp_seen_at() returns trigger
language plpgsql as $$
begin
    new.seen_at := now();
    if tg_op = 'UPDATE' and new.marked_unread_at is not distinct from old.marked_unread_at then
        new.marked_unread_at := null;
    elsif new.marked_unread_at is not null then
        new.marked_unread_at := clock_timestamp();
    end if;
    return new;
end $$;
