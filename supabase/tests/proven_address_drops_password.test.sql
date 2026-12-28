-- What an address newly proven does to the account's password: the confirmation of the address, or a
-- change of it, empties the password, unless an admin allowed the account to sign in with one
-- (`password_sign_in`). Every other update leaves it alone. Runs with `pnpm exec supabase test db` on
-- the local stack; everything is rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;

select plan(6);

select has_trigger('auth', 'users', 'proven_address_drops_password', 'auth.users carries the trigger');

insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data) values
    ('00000000-0000-0000-0000-00000000a001', 'unconfirmed@rerun.test', 'hash', null, '{"provider": "email"}'),
    ('00000000-0000-0000-0000-00000000a002', 'confirmed@rerun.test', 'hash', now(), '{"provider": "email"}'),
    ('00000000-0000-0000-0000-00000000a003', 'allowed@rerun.test', 'hash', null, '{"provider": "email", "password_sign_in": true}'),
    ('00000000-0000-0000-0000-00000000a004', 'signing-in@rerun.test', 'hash', now(), '{"provider": "email"}');

update auth.users set email_confirmed_at = now() where id = '00000000-0000-0000-0000-00000000a001';
select is(
    (select encrypted_password from auth.users where id = '00000000-0000-0000-0000-00000000a001'),
    '',
    'confirming the address empties the password'
);

update auth.users set email = 'moved@rerun.test' where id = '00000000-0000-0000-0000-00000000a002';
select is(
    (select encrypted_password from auth.users where id = '00000000-0000-0000-0000-00000000a002'),
    '',
    'changing the address empties the password'
);

update auth.users set email_confirmed_at = now() where id = '00000000-0000-0000-0000-00000000a003';
select is(
    (select encrypted_password from auth.users where id = '00000000-0000-0000-0000-00000000a003'),
    'hash',
    'an account allowed to sign in with a password keeps it when its address is confirmed'
);

update auth.users set email = 'allowed-moved@rerun.test' where id = '00000000-0000-0000-0000-00000000a003';
select is(
    (select encrypted_password from auth.users where id = '00000000-0000-0000-0000-00000000a003'),
    'hash',
    'an account allowed to sign in with a password keeps it when its address changes'
);

update auth.users set last_sign_in_at = now(), raw_user_meta_data = '{"locale": "fr"}' where id = '00000000-0000-0000-0000-00000000a004';
select is(
    (select encrypted_password from auth.users where id = '00000000-0000-0000-0000-00000000a004'),
    'hash',
    'a sign-in or a profile update leaves the password alone'
);

select * from finish();
rollback;
