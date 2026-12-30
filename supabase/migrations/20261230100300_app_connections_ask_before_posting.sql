-- "Ask before posting" of a LinkedIn or WhatsApp account (RER-1886): held here, and copied on the
-- server of every coworker acting with the account.
alter table public.app_connections add column if not exists ask_before_posting boolean not null default false;
