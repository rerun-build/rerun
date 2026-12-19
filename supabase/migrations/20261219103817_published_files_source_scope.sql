-- A coworker publishes from its own folder or from the folder the workspace shares: the same path in
-- each is a different file, so each gets its own link.
alter table public.published_files
    add column if not exists source_scope text not null default 'agent'
    constraint published_files_source_scope_check check (source_scope in ('agent', 'shared'));

create unique index if not exists published_files_agent_scope_path_key on public.published_files using btree (agent_id, source_scope, source_path);
