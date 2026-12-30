-- An API key acts with the access of the member who created it, so it goes with their account. A key
-- without an author stays what it was: one made for the workspace itself.
alter table public.api_keys
    drop constraint if exists api_keys_created_by_user_id_fkey,
    add constraint api_keys_created_by_user_id_fkey foreign key (created_by_user_id) references public.users(id) on delete cascade;

-- The keys whose account is already gone. Every key a member creates has carried its author since
-- 07/11/2026: one made after that without an author, signed by an address no account held then, lost
-- it. An account younger than the key took the address again later: it did not sign the key.
update public.api_keys as key
set revoked_at = now()
where key.created_by_user_id is null
  and key.revoked_at is null
  and key.created_at >= '2026-11-07'
  and key.created_by is not null
  and not exists (
      select 1 from auth.users account
      where lower(account.email) = lower(key.created_by) and account.created_at <= key.created_at
  );

-- The keys of the people who deleted their account themselves, whose row stays.
update public.api_keys as key
set revoked_at = now()
from public.users author
where author.id = key.created_by_user_id
  and author.deleted_at is not null
  and key.revoked_at is null;
