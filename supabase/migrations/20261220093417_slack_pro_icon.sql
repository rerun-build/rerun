-- Slack Pro was inserted without a logo, so every surface but AppIcon drew its category's glyph.
-- It takes the Slack row's, as LinkedIn Pro does.
update public.services
set icon = (select icon from public.services where slug = 'slack')
where slug = 'slack-pro' and icon is null;
