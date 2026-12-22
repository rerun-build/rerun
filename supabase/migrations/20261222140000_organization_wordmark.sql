-- An organization's full logo, worn instead of its icon and its name where a line has room (RER-1563):
-- a version for light pages and one for dark pages, either alone worn in both themes. And what fills
-- the half of its sign-in page beside the form: nothing, its colour moving, or its own picture.
alter table public.organizations add column if not exists wordmark_light_url text check (wordmark_light_url ~ '^https?://');
alter table public.organizations add column if not exists wordmark_dark_url text check (wordmark_dark_url ~ '^https?://');
alter table public.organizations add column if not exists sign_in_panel text not null default 'none' check (sign_in_panel in ('none', 'colors', 'image'));
-- Kept when another panel is picked, so going back to the picture finds it.
alter table public.organizations add column if not exists sign_in_image_url text check (sign_in_image_url ~ '^https?://');
