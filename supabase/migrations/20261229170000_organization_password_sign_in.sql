-- An organization may let its clients sign in with a password, besides the code (RER-1878). Off by
-- default. A client sets one only once their address is proven, from a session, and only while their
-- account works in that organization alone: the hub writes it with the service role, with
-- `password_sign_in` (which `drop_password_on_proven_address` keeps), the organization it belongs to
-- and when it was set. Supabase signs a password in anywhere, so turning the setting off erases every
-- password the organization gave: none of them opens anything any more.
alter table public.organizations add column if not exists password_sign_in boolean not null default false;

-- `p_user_id` erases one account's password, the whole organization's otherwise. Returns how many
-- accounts lost one.
create or replace function public.erase_organization_passwords(p_organization_id uuid, p_user_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
    erased integer;
begin
    update auth.users
    set encrypted_password = '',
        raw_app_meta_data = (coalesce(raw_app_meta_data, '{}'::jsonb) - 'password_organization_id' - 'password_set_at') || jsonb_build_object('password_sign_in', false)
    where raw_app_meta_data ->> 'password_organization_id' = p_organization_id::text
        and (p_user_id is null or id = p_user_id);
    get diagnostics erased = row_count;
    return erased;
end;
$$;

revoke execute on function public.erase_organization_passwords(uuid, uuid) from public, anon, authenticated;
grant execute on function public.erase_organization_passwords(uuid, uuid) to service_role;

-- Whatever turns the setting off (the console, the API, a hand in the dashboard) erases them.
create or replace function public.organization_password_sign_in_off()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform public.erase_organization_passwords(new.id);
    return new;
end;
$$;

revoke execute on function public.organization_password_sign_in_off() from public, anon, authenticated;

drop trigger if exists organization_password_sign_in_off on public.organizations;
create trigger organization_password_sign_in_off
    after update of password_sign_in on public.organizations
    for each row
    when (old.password_sign_in and not new.password_sign_in)
    execute function public.organization_password_sign_in_off();

-- An organization that goes takes its clients' passwords with it: nothing could erase them afterwards.
create or replace function public.organization_deleted_erases_passwords()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform public.erase_organization_passwords(old.id);
    return old;
end;
$$;

revoke execute on function public.organization_deleted_erases_passwords() from public, anon, authenticated;

drop trigger if exists organization_deleted_erases_passwords on public.organizations;
create trigger organization_deleted_erases_passwords
    before delete on public.organizations
    for each row
    execute function public.organization_deleted_erases_passwords();

-- Whether an account works somewhere the organization has no say: a workspace of another organization,
-- or one of Rerun's that is in use (a plan, a subscription even ended, credit, a coworker). A workspace
-- of Rerun's an account had to be given, and never used, does not count. The hub reads the rule from here
-- (`reachesBeyondOrganization`), so the triggers below and the hub never disagree.
create or replace function public.reaches_beyond_organization(p_user_id uuid, p_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select exists (
        select 1
        from public.workspace_members member
        join public.workspaces workspace on workspace.id = member.workspace_id
        where member.user_id = p_user_id
            and workspace.organization_id is distinct from p_organization_id
            and (
                workspace.organization_id is not null
                or workspace.plan is distinct from 'base'
                or workspace.subscription_status is not null
                or workspace.rerun_topup_micros is distinct from 0
                or exists (select 1 from public.agents agent where agent.workspace_id = workspace.id and agent.kind = 'coworker')
            )
    );
$$;

revoke execute on function public.reaches_beyond_organization(uuid, uuid) from public, anon, authenticated;
grant execute on function public.reaches_beyond_organization(uuid, uuid) to service_role;

-- A password an organization gave opens the account anywhere Supabase answers: it goes as soon as the
-- account works beyond that organization, without waiting for its next try on the organization's address.
create or replace function public.erase_password_reaching_beyond(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
    password_organization text;
begin
    select raw_app_meta_data ->> 'password_organization_id' into password_organization from auth.users where id = p_user_id;
    -- Written by the hub, always an id; anything else must not stop the write that called this.
    if password_organization is null or password_organization !~ '^[0-9a-fA-F-]{36}$' then
        return;
    end if;
    if public.reaches_beyond_organization(p_user_id, password_organization::uuid) then
        perform public.erase_organization_passwords(password_organization::uuid, p_user_id);
    end if;
end;
$$;

revoke execute on function public.erase_password_reaching_beyond(uuid) from public, anon, authenticated;

create or replace function public.erase_passwords_of_workspace_reaching_beyond(p_workspace_id bigint)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform public.erase_password_reaching_beyond(member.user_id)
    from public.workspace_members member
    join auth.users account on account.id = member.user_id
    where member.workspace_id = p_workspace_id
        and account.raw_app_meta_data ? 'password_organization_id';
end;
$$;

revoke execute on function public.erase_passwords_of_workspace_reaching_beyond(bigint) from public, anon, authenticated;

create or replace function public.workspace_member_reach_grows()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform public.erase_password_reaching_beyond(new.user_id);
    return new;
end;
$$;

revoke execute on function public.workspace_member_reach_grows() from public, anon, authenticated;

drop trigger if exists workspace_member_reach_grows on public.workspace_members;
create trigger workspace_member_reach_grows
    after insert on public.workspace_members
    for each row
    execute function public.workspace_member_reach_grows();

create or replace function public.workspace_reach_grows()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform public.erase_passwords_of_workspace_reaching_beyond(new.id);
    return new;
end;
$$;

revoke execute on function public.workspace_reach_grows() from public, anon, authenticated;

create or replace function public.coworker_reach_grows()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    perform public.erase_passwords_of_workspace_reaching_beyond(new.workspace_id);
    return new;
end;
$$;

revoke execute on function public.coworker_reach_grows() from public, anon, authenticated;

-- Only what can put a workspace to use: a debit of its credit, every run, does not come here.
drop trigger if exists workspace_reach_grows on public.workspaces;
create trigger workspace_reach_grows
    after update of organization_id, plan, subscription_status, rerun_topup_micros on public.workspaces
    for each row
    when (
        old.organization_id is distinct from new.organization_id
        or (
            new.organization_id is null
            and (
                old.plan is distinct from new.plan
                or old.subscription_status is distinct from new.subscription_status
                or (old.rerun_topup_micros = 0 and new.rerun_topup_micros <> 0)
            )
        )
    )
    execute function public.workspace_reach_grows();

drop trigger if exists coworker_reach_grows on public.agents;
create trigger coworker_reach_grows
    after insert on public.agents
    for each row
    when (new.kind = 'coworker')
    execute function public.coworker_reach_grows();
