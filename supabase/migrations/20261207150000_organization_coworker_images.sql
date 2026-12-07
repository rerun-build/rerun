-- RER-809: in a white label workspace a coworker wears a picture, not Rerun's buddy. The organization
-- keeps the library its clients pick from, and the picture of its Chief of Staff.
--
-- The default is the base library (BASE_COWORKER_IMAGES of @rerun/contracts, served from
-- apps/ui/public/coworker-images): adding the column with it gives it to every organization that
-- exists, and to each one opened later. The agency keeps, renames or removes these and adds its own.
alter table public.organizations
    add column if not exists coworker_images jsonb not null default '[
        {"id":"base-contrast-indigo","name":"Indigo","url":"/coworker-images/contrast/indigo.webp"},
        {"id":"base-analog-indigo","name":"Indigo mist","url":"/coworker-images/analog/indigo.webp"},
        {"id":"base-contrast-blue","name":"Blue","url":"/coworker-images/contrast/blue.webp"},
        {"id":"base-analog-blue","name":"Blue mist","url":"/coworker-images/analog/blue.webp"},
        {"id":"base-contrast-purple","name":"Purple","url":"/coworker-images/contrast/purple.webp"},
        {"id":"base-analog-purple","name":"Purple mist","url":"/coworker-images/analog/purple.webp"},
        {"id":"base-contrast-pink","name":"Pink","url":"/coworker-images/contrast/pink.webp"},
        {"id":"base-analog-pink","name":"Pink mist","url":"/coworker-images/analog/pink.webp"},
        {"id":"base-contrast-magenta","name":"Magenta","url":"/coworker-images/contrast/magenta.webp"},
        {"id":"base-analog-magenta","name":"Magenta mist","url":"/coworker-images/analog/magenta.webp"},
        {"id":"base-contrast-green","name":"Green","url":"/coworker-images/contrast/green.webp"},
        {"id":"base-analog-green","name":"Green mist","url":"/coworker-images/analog/green.webp"},
        {"id":"base-contrast-emerald","name":"Emerald","url":"/coworker-images/contrast/emerald.webp"},
        {"id":"base-analog-emerald","name":"Emerald mist","url":"/coworker-images/analog/emerald.webp"},
        {"id":"base-contrast-orange","name":"Orange","url":"/coworker-images/contrast/orange.webp"},
        {"id":"base-analog-orange","name":"Orange mist","url":"/coworker-images/analog/orange.webp"},
        {"id":"base-contrast-sky","name":"Sky","url":"/coworker-images/contrast/sky.webp"},
        {"id":"base-analog-sky","name":"Sky mist","url":"/coworker-images/analog/sky.webp"},
        {"id":"base-contrast-teal","name":"Teal","url":"/coworker-images/contrast/teal.webp"},
        {"id":"base-analog-teal","name":"Teal mist","url":"/coworker-images/analog/teal.webp"}
    ]'::jsonb,
    add column if not exists chief_of_staff_image_url text;

alter table public.organizations drop constraint if exists organizations_coworker_images_is_array;
alter table public.organizations
    add constraint organizations_coworker_images_is_array check (jsonb_typeof(coworker_images) = 'array' and jsonb_array_length(coworker_images) <= 60);
