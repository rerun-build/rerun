-- The mobile app's own announcements (RER-1426): an entry written for the phone opens in the app's
-- What's new sheet, and the public /changelog page lists it with the rest of what Rerun ships.
do $$
declare
    audience_check text;
begin
    select con.conname into audience_check
    from pg_constraint con
    join pg_attribute att on att.attrelid = con.conrelid and att.attnum = any (con.conkey)
    where con.conrelid = 'public.changelog_entries'::regclass and con.contype = 'c' and att.attname = 'audience';
    if audience_check is not null then
        execute format('alter table public.changelog_entries drop constraint %I', audience_check);
    end if;
end $$;

alter table public.changelog_entries
    add constraint changelog_entries_audience_check check (audience in ('rerun', 'white_label', 'both', 'mobile'));

drop policy if exists "changelog_entries_select_published" on public.changelog_entries;
create policy "changelog_entries_select_published"
    on public.changelog_entries
    for select
    to anon, authenticated
    using (published_at is not null and published_at <= now() and audience in ('rerun', 'both', 'mobile'));

-- The phone has its own "already read" cursor: closing the sheet on the phone must not mark as read
-- what the web has not shown yet, nor the other way round. Read and written by the service role only.
alter table public.users
    add column if not exists mobile_changelog_seen_at timestamptz not null default now();
