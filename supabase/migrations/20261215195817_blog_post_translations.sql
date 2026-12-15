-- The blog speaks the 17 languages of rerun.build (RER-1194). A post is written in one language, English
-- by default: an English post is translated into every other language when it is saved, one row per
-- language below; a post written in another language exists in that language only.
alter table public.blog_posts
    add column if not exists locale text not null default 'en';

-- `source` is the hash of the post the translation was made from: a post edited later shows its
-- translation as outdated until it is translated again.
create table public.blog_post_translations (
    post_id uuid not null references public.blog_posts (id) on delete cascade,
    locale text not null,
    title text not null,
    excerpt text,
    body_mdx text not null,
    meta_title text,
    meta_description text,
    faq jsonb not null default '[]'::jsonb,
    source text not null,
    translated_at timestamptz not null default now(),
    primary key (post_id, locale)
);

create index blog_post_translations_locale_idx on public.blog_post_translations (locale);

alter table public.blog_post_translations enable row level security;
revoke all on table public.blog_post_translations from anon, authenticated;
grant select on table public.blog_post_translations to anon, authenticated;
grant all on table public.blog_post_translations to service_role;

create policy "blog_post_translations_select_published"
    on public.blog_post_translations
    for select
    to anon, authenticated
    using (exists (select 1 from public.blog_posts post where post.id = post_id and post.published = true));

create policy two_step_required on public.blog_post_translations as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');
