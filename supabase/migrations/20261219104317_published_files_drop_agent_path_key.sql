-- The code before source_scope upserts on (agent_id, source_path): this index goes only once prod
-- serves the code that upserts on (agent_id, source_scope, source_path).
drop index if exists public.published_files_agent_path_key;
