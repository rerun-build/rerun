-- Rerun Academy (RER-926): the team's YouTube guides, listed on the public /academy page and in the
-- app's Help menu. One list for everyone, like the changelog, so published rows are readable by anon.
-- The video itself stays on YouTube: a row only holds its link.

create table public.academy_videos (
    id uuid primary key default gen_random_uuid(),
    slug text not null unique,
    title text not null,
    summary text not null,
    -- Free text: the page groups videos by it, and a new topic needs no migration.
    topic text not null,
    video_url text not null,
    duration_seconds integer not null check (duration_seconds > 0),
    -- null = draft, future = scheduled, past = live.
    published_at timestamptz,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index academy_videos_published_idx
    on public.academy_videos (published_at desc)
    where published_at is not null;

alter table public.academy_videos enable row level security;
revoke all on table public.academy_videos from anon, authenticated;
grant select on table public.academy_videos to anon, authenticated;
grant all on table public.academy_videos to service_role;

create policy "academy_videos_select_published"
    on public.academy_videos
    for select
    to anon, authenticated
    using (published_at is not null and published_at <= now());

create policy two_step_required on public.academy_videos as restrictive for all to authenticated
    using (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2')
    with check (coalesce((select auth.jwt()) -> 'app_metadata' ->> 'two_step', 'false') <> 'true' or (select auth.jwt()) ->> 'aal' = 'aal2');
