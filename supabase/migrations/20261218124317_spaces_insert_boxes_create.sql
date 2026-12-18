-- Creating a Box asks `boxes.create` from the browser too, as the hub does (RER-1349). The board creates
-- its Boxes through the hub, so no write of the app loses anything: a Viewer or a Billing role no longer
-- inserts one over PostgREST.
alter policy spaces_insert_own_workspace on public.spaces
    with check (workspace_id in (select public.current_workspace_ids()) and workspace_id in (select public.permitted_workspace_ids('boxes.create')));
