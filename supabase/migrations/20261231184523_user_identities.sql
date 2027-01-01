-- The names, addresses and photos of a list of accounts in one read. PostgREST does not see auth.users, and
-- the auth API answers one account per request: a page that lists the people of every client asks here.
create or replace function public.user_identities(p_user_ids uuid[])
returns table (id uuid, email text, user_metadata jsonb, app_metadata jsonb)
language sql
stable
security definer
set search_path = ''
as $$
    select account.id, account.email::text, account.raw_user_meta_data, account.raw_app_meta_data
    from auth.users account
    where account.id = any (p_user_ids);
$$;
revoke all on function public.user_identities(uuid[]) from public, anon, authenticated;
grant execute on function public.user_identities(uuid[]) to service_role;
