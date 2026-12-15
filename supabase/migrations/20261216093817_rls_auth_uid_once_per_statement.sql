-- The policies that called `auth.uid()` bare had Postgres evaluate it again for every row they
-- checked; written `(select auth.uid())`, it is an initplan read once per statement. Same rows, same
-- roles, same commands: only how often the caller's id is read changes. `alter policy` keeps each one
-- permissive and on the roles it had.
--
-- The select policy of `notifications` also loses its correlated `not exists`: the foreman agents are
-- read once per statement instead of once per row. `agent_id` null passes as before.
-- `unseen_runs` reads the caller once already (`caller constant uuid := auth.uid()`) and never copied
-- that clause (it only counts what the caller is a recipient of): nothing to carry there.

alter policy "Users can update their own record" on public.users
    using ((select auth.uid()) = id)
    with check ((select auth.uid()) = id);

alter policy "Users can view their own record" on public.users
    using ((select auth.uid()) = id);

alter policy "Members can view their own memberships" on public.workspace_members
    using (user_id = (select auth.uid()));

alter policy "Users can view sessions for their agents" on public.sessions
    using (agent_id in (select public.visible_agent_ids()) and (owner_user_id is null or owner_user_id = (select auth.uid())));

alter policy "Users can insert sessions for their agents" on public.sessions
    with check (agent_id in (select public.visible_agent_ids()) and (owner_user_id is null or owner_user_id = (select auth.uid())));

alter policy "Users can update sessions for their agents" on public.sessions
    using (agent_id in (select public.visible_agent_ids()) and (owner_user_id is null or owner_user_id = (select auth.uid())))
    with check (agent_id in (select public.visible_agent_ids()) and (owner_user_id is null or owner_user_id = (select auth.uid())));

alter policy "Users can delete sessions for their agents" on public.sessions
    using (agent_id in (select public.visible_agent_ids()) and (owner_user_id is null or owner_user_id = (select auth.uid())));

alter policy "Members read their own reads" on public.session_reads
    using (user_id = (select auth.uid()));

alter policy "Members record their own reads in their workspace sessions" on public.session_reads
    with check (
        user_id = (select auth.uid())
        and exists (select 1 from public.sessions s where s.id = session_reads.session_id and s.agent_id in (select public.visible_agent_ids()))
    );

alter policy "Members update their own reads" on public.session_reads
    using (user_id = (select auth.uid()))
    with check (user_id = (select auth.uid()));

alter policy notifications_select_workspace_members on public.notifications
    using (
        workspace_id in (select public.current_workspace_ids())
        and (agent_id is null or agent_id in (select public.visible_agent_ids()))
        and (space_id is null or space_id in (select public.visible_space_ids()))
        and (
            recipients ? (select auth.uid())::text
            or (
                engine_agent_id is distinct from 'foreman'
                and (agent_id is null or agent_id not in (select a.id from public.agents a where a.kind = 'foreman'))
            )
        )
    );

alter policy workspace_apps_select_workspace_members on public.workspace_apps
    using (workspace_id in (select workspace_members.workspace_id from public.workspace_members where workspace_members.user_id = (select auth.uid())));

alter policy app_connections_select_workspace_members on public.app_connections
    using (workspace_id in (select workspace_members.workspace_id from public.workspace_members where workspace_members.user_id = (select auth.uid())));

alter policy "own rows or admin" on public.space_members
    using (user_id = (select auth.uid()) or workspace_id in (select public.current_admin_workspace_ids()));

alter policy remote_computers_select_workspace_members on public.remote_computers
    using (workspace_id in (select workspace_members.workspace_id from public.workspace_members where workspace_members.user_id = (select auth.uid())));

alter policy foreman_conversations_select_own on public.foreman_conversations
    using (
        user_id = (select auth.uid())
        and workspace_id in (select workspace_members.workspace_id from public.workspace_members where workspace_members.user_id = (select auth.uid()))
    );

alter policy app_connection_routes_select_workspace_members on public.app_connection_routes
    using (connection_id in (
        select app_connections.id from public.app_connections
        where app_connections.workspace_id in (select workspace_members.workspace_id from public.workspace_members where workspace_members.user_id = (select auth.uid()))
    ));

alter policy "Members send the cursors of their workspace" on realtime.messages
    with check (
        extension in ('broadcast', 'presence')
        and realtime.topic() in (
            select 'cursors:' || member.workspace_id
            from public.workspace_members member
            where member.user_id = (select auth.uid()) and not member.organization_staff
        )
    );
