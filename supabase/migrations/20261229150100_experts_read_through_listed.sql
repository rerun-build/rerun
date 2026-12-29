-- The site reads `listed_experts` (20261229150000): nothing reads `experts` as a visitor any more, and
-- a published profile whose organization stopped paying must not stay readable through the API.
-- Applied once the code that reads the view serves production.
drop policy if exists "public read published experts" on public.experts;
revoke all on table public.experts from anon, authenticated;
revoke select (availability, avatar_url, banner_url, bio, budget, created_at, featured, github_url, id, languages, linkedin_url, location, name, seo_indexed, skills, slug, status, type, updated_at, website_url, x_url) on public.experts from anon, authenticated;
