-- Whether the clients of a white label organization read this entry too (RER-1882), under the name of
-- their agency: in the app and on the /changelog page of its address. Decided entry by entry, since most
-- speak of what Rerun sells or of the console, so nothing reaches them until someone says so.
alter table public.changelog_entries
    add column if not exists for_clients boolean not null default false;
