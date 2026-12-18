-- The catalogue of apps as the "Vault and connectors" screen shows it.
-- `featured_rank`: the apps Rerun puts first ("Featured" on the phone, the empty Vault on the web), in
--   this order; null for every other app.
-- `can`: one sentence of what the coworkers will do with the app once it is connected, in English,
--   written by the add-service skill beside `summary`.
-- `summary_i18n`, `can_i18n`: those two sentences in the other languages, `{ "<locale>": { "text",
--   "source" } }`. `source` is the hash of the English they were made from: an outdated one is not served.
alter table public.services
    add column if not exists featured_rank smallint,
    add column if not exists can text not null default '',
    add column if not exists summary_i18n jsonb not null default '{}'::jsonb,
    add column if not exists can_i18n jsonb not null default '{}'::jsonb;

update public.services as service
set featured_rank = featured.rank
from (values ('gmail', 1), ('google-calendar', 2), ('notion', 3), ('hubspot', 4)) as featured (slug, rank)
where service.slug = featured.slug
  and service.featured_rank is null;
