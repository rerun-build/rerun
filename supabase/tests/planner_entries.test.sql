begin;
create extension if not exists pgtap with schema extensions;
set search_path to public, extensions;
select plan(18);

insert into auth.users (id, email) values
    ('00000000-0000-0000-0000-00000000c101', 'planner-admin@rerun.test'),
    ('00000000-0000-0000-0000-00000000c102', 'planner-member@rerun.test');
insert into public.workspaces (id, icon_url, name) values (990701, '', 'Studio'), (990702, '', 'Other');
insert into public.users (id, workspace_id)
select id, 990701 from auth.users where email like 'planner-%@rerun.test'
on conflict (id) do update set workspace_id = excluded.workspace_id;
insert into public.workspace_members (user_id, workspace_id, role, box_scope) values
    ('00000000-0000-0000-0000-00000000c101', 990701, 'admin', 'all'),
    ('00000000-0000-0000-0000-00000000c102', 990701, 'member', 'all'),
    ('00000000-0000-0000-0000-00000000c101', 990702, 'admin', 'all');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000c101","role":"authenticated"}', true);
insert into public.planner_entries (workspace_id, kind, title) values (990701, 'task', 'Review'), (990702, 'note', 'Private');
update public.planner_entries set assignee_id = '00000000-0000-0000-0000-00000000c102' where title = 'Review';
select is((select assignee_id from public.planner_entries where title = 'Review'), '00000000-0000-0000-0000-00000000c102'::uuid, 'assign a teammate');
select throws_ok($$insert into public.planner_entries (workspace_id, kind, title, assignee_id) values (990702, 'task', 'Outside', '00000000-0000-0000-0000-00000000c102')$$,
    '23503', null, 'a user from another workspace cannot be assigned');
select throws_ok($$update public.planner_entries set assignee_id = '00000000-0000-0000-0000-00000000c101' where kind = 'note'$$,
    '23514', null, 'a note cannot have an assignee');
select throws_ok($$insert into public.planner_entries (workspace_id, kind, title, day, assignee_id) values (990701, 'event', 'Assigned', current_date, '00000000-0000-0000-0000-00000000c101')$$,
    '23514', null, 'an event cannot have an assignee');
select throws_ok($$update public.planner_entries set workspace_id = 990702 where workspace_id = 990701$$,
    '42501', null, 'even a member of both workspaces cannot move an entry');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000c102","role":"authenticated"}', true);
select is((select count(*)::int from public.planner_entries), 1, 'members see their workspace only');
update public.planner_entries set assignee_id = null where title = 'Review';
select is((select assignee_id from public.planner_entries where title = 'Review'), null::uuid, 'a teammate can clear an assignment');
update public.planner_entries set done = true, assignee_id = '00000000-0000-0000-0000-00000000c102' where title = 'Review';
select is((select done from public.planner_entries where title = 'Review'), true, 'a teammate completes a task');
insert into public.planner_entries (workspace_id, kind, title, day) values (990701, 'event', 'Review day', '2027-01-01');
select is((select day from public.planner_entries where kind = 'event'), date '2027-01-01', 'an event keeps its calendar day');
select throws_ok($$insert into public.planner_entries (workspace_id, kind, title) values (990702, 'note', 'Wrong')$$,
    '42501', null, 'a member cannot write to another workspace');
select throws_ok($$insert into public.planner_entries (workspace_id, kind, title) values (990701, 'event', 'Missing date')$$,
    '23514', null, 'events need a date');
select throws_ok($$insert into public.planner_entries (workspace_id, kind, title, done) values (990701, 'note', 'Note', true)$$,
    '23514', null, 'only tasks can be completed');
select throws_ok($$update public.planner_entries set title = '  '$$, '23514', null, 'blank titles are refused');
select throws_ok($$update public.planner_entries set updated_at = now()$$, '42501', null, 'the server owns the revision');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000c102","role":"authenticated","app_metadata":{"two_step":true},"aal":"aal1"}', true);
select is((select count(*)::int from public.planner_entries), 0, 'two-step verification is required');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000c102","role":"authenticated","app_metadata":{"two_step":true},"aal":"aal2"}', true);
select is((select count(*)::int from public.planner_entries), 2, 'a verified session can read the planner');
delete from public.planner_entries where kind <> 'task';
reset role;
delete from public.workspace_members where workspace_id = 990701 and user_id = '00000000-0000-0000-0000-00000000c102';
select is((select count(*)::int from public.planner_entries where workspace_id = 990701 and title = 'Review' and done and assignee_id is null), 1, 'leaving clears the assignment and preserves the task');
select is((select count(*)::int from public.planner_entries where workspace_id = 990702), 1, 'a delete leaves other workspaces intact');
select * from finish();
rollback;
