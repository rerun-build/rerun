-- A white label organization keeps its own templates: captured from its coworkers, never reviewed nor
-- priced, and offered to its own workspaces only. `organization_reach` says which ones: `internal` (the
-- agency's team alone), `all` (every workspace of the organization) or `chosen` (those of
-- `organization_workspace_ids`). A template of Rerun has none of these.
alter table public.templates
    add column if not exists organization_id uuid references public.organizations (id) on delete cascade,
    add column if not exists organization_reach text,
    add column if not exists organization_workspace_ids bigint[] not null default '{}',
    add column if not exists source_workspace_id bigint references public.workspaces (id) on delete set null;

-- The catalogue filters on it from the browser: without the grant, every read that names the column
-- is refused. The policies below already hide an agency's rows, so it shows nothing more.
grant select (organization_id) on public.templates to anon;
grant select (organization_id) on public.templates to authenticated;

alter table public.templates drop constraint if exists templates_organization_reach_check;
alter table public.templates
    add constraint templates_organization_reach_check check (
        (organization_id is null and organization_reach is null)
        or (organization_id is not null and organization_reach in ('internal', 'all', 'chosen'))
    );

create index if not exists templates_organization_id_idx on public.templates (organization_id) where organization_id is not null;

-- An agency's template holds the know-how it sells: no visitor and no member reads it from the browser.
drop policy if exists "anon reads public templates" on public.templates;
create policy "anon reads public templates" on public.templates as permissive for select to anon
    using (organization_id is null and (status = 'unlisted'::public.template_status or (status = 'published'::public.template_status and show_in_marketplace)));

drop policy if exists "members read listed templates" on public.templates;
create policy "members read listed templates" on public.templates as permissive for select to authenticated
    using (organization_id is null and (status = 'unlisted'::public.template_status or (status = 'published'::public.template_status and (show_in_marketplace or show_in_library))));
