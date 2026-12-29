-- The install instructions an organization writes for the Chief of Staff of the workspaces its template
-- is installed in (RER-1580): sent to it as its first words there, the way a coworker's own install
-- instructions are. Null when the template asks nothing of the Chief of Staff.
alter table public.templates add column if not exists chief_of_staff_install text;
