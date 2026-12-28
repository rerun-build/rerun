-- Rerun signs in with a code or a passkey, and a password only on the accounts an admin allowed to
-- (`app_metadata.password_sign_in`, set in /admin/users). Any other password is a value nobody needs:
-- once an address is proven, by its confirmation or by a change of it, the account keeps none. The web,
-- the mobile app, an organization's sign-in, a link opened from the email and the phone all prove an
-- address through this row, whatever the auth hooks of the install. A change of address is confirmed
-- only by its code, typed in the session that asked for it: its email carries no link.
create or replace function public.drop_password_on_proven_address()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    if coalesce(new.raw_app_meta_data ->> 'password_sign_in', 'false') = 'true' then
        return new;
    end if;
    if (old.email_confirmed_at is null and new.email_confirmed_at is not null)
        or new.email is distinct from old.email then
        new.encrypted_password := '';
    end if;
    return new;
end;
$$;

revoke execute on function public.drop_password_on_proven_address() from public, anon, authenticated;

drop trigger if exists proven_address_drops_password on auth.users;
create trigger proven_address_drops_password
    before update of email_confirmed_at, email on auth.users
    for each row execute function public.drop_password_on_proven_address();

-- An account confirmed before this migration never goes through the trigger again, so it loses now the
-- password it may still hold. Supabase draws a random one for every account opened with a code.
update auth.users
set encrypted_password = ''
where encrypted_password <> ''
    and coalesce(raw_app_meta_data ->> 'password_sign_in', 'false') <> 'true';
