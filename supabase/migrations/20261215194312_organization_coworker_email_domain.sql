-- An organization's second domain (RER-1173): the one its coworkers' addresses are on, received on
-- as well as sent from. It lives through the same steps as the sending domain, so it is one more row
-- of the same table, one per purpose.

alter table public.organization_email_domains add column if not exists purpose text not null default 'sending';

alter table public.organization_email_domains drop constraint if exists organization_email_domains_purpose_value;
alter table public.organization_email_domains add constraint organization_email_domains_purpose_value check (purpose in ('sending', 'coworkers'));

alter table public.organization_email_domains drop constraint if exists organization_email_domains_organization_id_key;
create unique index if not exists organization_email_domains_organization_purpose_key on public.organization_email_domains (organization_id, purpose);
