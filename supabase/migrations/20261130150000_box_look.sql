alter table public.spaces add column look jsonb;

alter table public.spaces add constraint spaces_look_size check (look is null or pg_column_size(look) <= 32768);
