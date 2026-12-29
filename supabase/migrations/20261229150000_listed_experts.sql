-- The public directory of experts lists the organizations that pay for a White Label plan, and nobody
-- else (RER-1896). A profile belongs to one organization; Rerun's team links it in the admin.
alter table public.experts
    add column organization_id uuid unique references public.organizations(id) on delete set null;

-- The one place the rule is written: every public surface reads this view, never `experts`. It is read
-- with its owner's rights, since a visitor may not read an organization's billing. Read each time, a
-- plan that lapses takes its profile out, and a payment brings it back.
--   * a trial (`trialing`), a failed payment and an ended subscription are not `active`;
--   * a cancellation on its way still is, until the end of the month paid;
--   * an organization billed by hand has no subscription to read: linking its profile vouches for it.
create view public.listed_experts as
    select
        e.id, e.slug, e.name, e.type, e.location, e.bio, e.budget, e.availability, e.avatar_url, e.banner_url,
        e.skills, e.languages, e.x_url, e.linkedin_url, e.github_url, e.website_url, e.featured, e.seo_indexed,
        e.created_at, e.updated_at
    from public.experts e
    join public.organizations o on o.id = e.organization_id
    where e.status = 'published'
        and o.status = 'active'
        and o.ended_at is null
        and (o.billing = 'manual' or o.subscription_status = 'active');

revoke all on table public.listed_experts from anon, authenticated, service_role;
grant select on table public.listed_experts to anon, service_role;
