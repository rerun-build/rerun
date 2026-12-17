-- How the person who opened a workspace reached Rerun: `{ first, last }`, each the UTMs, the ad click
-- ids and the referring site of a visit, read from the `rr_attribution` and `rr_last_attribution`
-- cookies when the account is provisioned. Copied into the metadata of its Stripe subscription.
-- Null: nothing was known (no campaign, a refusal of the cookies, the mobile app, an organization).
-- No grant to `authenticated`: the hub alone reads it, with the service role.
alter table public.workspaces
    add column if not exists attribution jsonb;
