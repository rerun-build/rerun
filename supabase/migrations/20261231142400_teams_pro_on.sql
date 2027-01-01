-- Teams joins the catalogue, once the code that knows the 'teams' app is the one that runs.
update public.services set enabled = true, updated_at = now() where slug = 'teams-pro';
