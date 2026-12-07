-- The models an organization offers its workspaces, and what each workspace runs of them
-- (CatalogEntry and WorkspaceModelSettings in packages/contracts/src/organization-models.ts).

-- The catalogue: the three Rerun tiers first, under their alias, then the organization's own OpenRouter
-- models. Null: the three tiers, as `model_tiers` sets them. `model_tiers` stays written alongside for a
-- hub that predates this column, until no such hub runs.
alter table public.organizations add column if not exists model_catalog jsonb;

-- A workspace may pay for its models with its own OpenRouter key, kept like the organization's
-- (20261203170000_organization_model_key): sealed, opened by the hub alone, the last 4 characters as a
-- hint, and why OpenRouter refused it on its last call. Its allowed models, default model and monthly cap
-- go in `organization_settings.models`.
alter table public.workspaces add column if not exists model_key_sealed text;
alter table public.workspaces add column if not exists model_key_hint text;
alter table public.workspaces add column if not exists model_key_error text;

-- `workspaces` was readable by the whole table, and the app follows its row in realtime: the key would
-- reach every member's browser. It is now granted column by column, every column but these three. A
-- column added later that the browser reads needs its own `grant select (...)`, which
-- apps/ui/supabase/workspaces-column-grants.test.ts checks.
do $$
declare
    readable text;
begin
    select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into readable
    from information_schema.columns
    where table_schema = 'public'
      and table_name = 'workspaces'
      and column_name not in ('model_key_sealed', 'model_key_hint', 'model_key_error');

    execute 'revoke select on table public.workspaces from anon, authenticated';
    execute format('grant select (%s) on table public.workspaces to anon, authenticated', readable);
end
$$;
