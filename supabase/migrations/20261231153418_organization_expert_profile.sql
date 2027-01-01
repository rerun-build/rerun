-- An agency writes its own profile of the Experts page from its console: a line of presentation, a video,
-- its links and its projects in pictures come on top of what a profile held, and it puts the profile on
-- the page itself. `submitted_at` keeps the day it last did, so a profile taken off tells itself apart
-- from one that was never shown.
alter table public.experts
    add column if not exists headline text,
    add column if not exists video_url text,
    add column if not exists links text[] not null default '{}',
    add column if not exists projects jsonb not null default '[]'::jsonb,
    add column if not exists submitted_at timestamptz;

alter table public.experts drop constraint if exists experts_profile_limits;
alter table public.experts add constraint experts_profile_limits check (
    char_length(headline) <= 90
    and char_length(video_url) <= 200
    and cardinality(links) <= 8
    and case when jsonb_typeof(projects) = 'array' then jsonb_array_length(projects) <= 12 else false end
);

update public.experts set submitted_at = updated_at
where status = 'published' and organization_id is not null and submitted_at is null;

-- An organization billed by hand has no subscription that says it pays: Rerun's team says whether it may
-- be listed. The ones listed the day this lands stay so. Written with the column, so running it again
-- never switches back on what the team switched off.
do $$
begin
    if not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'organizations' and column_name = 'expert_listing_manual') then
        alter table public.organizations add column expert_listing_manual boolean not null default false;
        update public.organizations o set expert_listing_manual = true
        where o.billing = 'manual'
            and exists (select 1 from public.experts e join public.listed_experts l on l.id = e.id where e.organization_id = o.id);
    end if;
end $$;

-- The one place the listing rule is written (20261229150000). A trial, a plan not started, a failed payment
-- and an ended subscription are not `active`; an organization billed by hand is listed once Rerun's team
-- allows it. A profile without a picture of its own wears the logo of its organization.
create or replace view public.listed_experts as
    select
        e.id, e.slug, e.name, e.type, e.location, e.bio, e.budget, e.availability, coalesce(e.avatar_url, o.icon_url) as avatar_url, e.banner_url,
        e.skills, e.languages, e.x_url, e.linkedin_url, e.github_url, e.website_url, e.featured, e.seo_indexed,
        e.created_at, e.updated_at, e.headline, e.video_url, e.links, e.projects
    from public.experts e
    join public.organizations o on o.id = e.organization_id
    where e.status = 'published'
        and o.status = 'active'
        and o.ended_at is null
        and case when o.billing = 'manual' then o.expert_listing_manual else o.subscription_status = 'active' end;

revoke all on table public.listed_experts from anon, authenticated, service_role;
grant select on table public.listed_experts to anon, service_role;
