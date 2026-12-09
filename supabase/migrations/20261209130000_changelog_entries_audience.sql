-- Who an entry speaks to (RER-857): the Rerun app and its public /changelog page, the team of a
-- white label organization in its console, or both. The existing entries were written for the app,
-- so the default keeps them there.
alter table public.changelog_entries
    add column if not exists audience text not null default 'rerun'
        check (audience in ('rerun', 'white_label', 'both'));

-- Only what the public page shows is public: an entry for organizations is read by their team in the
-- console, through the service role, never by the anon key nor by a signed in client of an agency.
drop policy if exists "changelog_entries_select_published" on public.changelog_entries;
create policy "changelog_entries_select_published"
    on public.changelog_entries
    for select
    to anon, authenticated
    using (published_at is not null and published_at <= now() and audience in ('rerun', 'both'));

-- The console's feed has its own "already read" cursor: closing an entry in the app must not mark as
-- read an older one of the console, nor the other way round. Read and written by the service role only.
alter table public.users
    add column if not exists organization_changelog_seen_at timestamptz not null default now();
