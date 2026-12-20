-- The name a coworker's mail is signed with (RER-1488), set by whoever manages it. Null signs with the
-- coworker's own name. Only the hub reads and writes it, through the service role: unlike the address
-- columns, it is not granted to `authenticated`.

alter table public.agents add column if not exists email_sender_name text;

alter table public.agents drop constraint if exists agents_email_sender_name_length;
alter table public.agents add constraint agents_email_sender_name_length check (email_sender_name is null or char_length(email_sender_name) between 1 and 64);
