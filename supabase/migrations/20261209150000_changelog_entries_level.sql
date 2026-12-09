-- How loud an entry is (RER-879): an announcement opens the corner card and the What's new menu of the
-- app, an improvement or a fix only shows on the public /changelog page, in the lists under its week.
-- Every entry written so far was an announcement, so the default keeps them where they are.
alter table public.changelog_entries
    add column if not exists level text not null default 'highlight'
        check (level in ('highlight', 'improvement', 'fix'));
