-- An organization's full theme: the variables it set in light and dark, its fonts and its own CSS,
-- checked by the app before it is written. Null keeps the single color of `organizations.color`.
alter table public.organizations add column if not exists theme jsonb check (theme is null or jsonb_typeof(theme) = 'object');
