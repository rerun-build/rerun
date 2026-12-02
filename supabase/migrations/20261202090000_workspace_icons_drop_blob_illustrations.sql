-- The blob illustrations are gone: a workspace without a logo of its own now shows its initial in
-- liquid chrome, drawn by the app from its name. Every icon that still points at one of them is
-- cleared, so it shows its letter. A logo uploaded or taken from a link is left as it is.
update public.workspaces
set icon_url = null
where icon_url like '%/blob-illustrations/%';
