-- The glossary of rerun.build (RER-1422, RER-1622): one plain answer per AI agent term, at /glossary/<slug>. Written in
-- English only and published through the CMS API, like the blog: published rows are readable by anon. The API checks
-- the writing rules (lengths, links, refused phrases); the table only holds what no row may break.

create table public.glossary_terms (
    id uuid primary key default gen_random_uuid(),
    slug text not null unique check (char_length(slug) <= 50 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    term text not null,
    aliases text[] not null default '{}' check (cardinality(aliases) <= 5),
    short_definition text not null,
    body_mdx text not null,
    in_rerun_title text not null,
    in_rerun_mdx text not null,
    -- The Rerun page the card links to, as a path of the site (`/features/bring-your-own-ai`).
    rerun_page text not null check (rerun_page like '/%'),
    related_terms text[] not null default '{}' check (cardinality(related_terms) <= 4),
    related_post text,
    -- [{ "question": "…", "answer": "…" }], three at most.
    faq jsonb not null default '[]'::jsonb check (jsonb_typeof(faq) = 'array' and jsonb_array_length(faq) <= 3),
    meta_title text check (meta_title is null or char_length(meta_title) <= 52),
    published boolean not null default false,
    -- Set by the API on the first publication, never typed.
    published_at timestamptz,
    -- Moves only when the definition, the body, the card or the FAQ change: the page's `dateModified` and its lastmod.
    content_updated_at timestamptz not null default now(),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index glossary_terms_published_idx
    on public.glossary_terms (slug)
    where published;

alter table public.glossary_terms enable row level security;
revoke all on table public.glossary_terms from anon, authenticated;
grant select on table public.glossary_terms to anon, authenticated;
grant all on table public.glossary_terms to service_role;

create policy "glossary_terms_select_published"
    on public.glossary_terms
    for select
    to anon, authenticated
    using (published);

create policy two_step_required on public.glossary_terms as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');
