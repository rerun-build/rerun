-- A row of the catalogue another one replaces: it leaves the catalogue where the other one is offered,
-- and stays readable for the coworkers that already hold it.
alter table public.services add column if not exists replaced_by text references public.services (slug) on update cascade on delete set null;

update public.services
set name = 'Slack',
    manifest = jsonb_set(
        jsonb_set(manifest, '{name}', '"Slack"'),
        '{description}',
        to_jsonb('The coworker joins your Slack as an app of its own, with its name and its face. Anyone in the Slack can mention it in a channel or send it a direct message: it answers in the thread, asks its questions and its approvals with buttons, and the conversation is also in Rerun. It can post in other channels, read a thread and send a file.'::text)
    ),
    enabled = true,
    updated_at = now()
where slug = 'slack-pro';

update public.services
set manifest = replace(manifest::text, '# Slack Pro', '# Slack')::jsonb
where slug = 'slack-pro';

update public.services
set name = 'Telegram',
    manifest = jsonb_set(
        jsonb_set(manifest, '{name}', '"Telegram"'),
        '{description}',
        to_jsonb('The coworker gets a Telegram bot of its own, made once with @BotFather. Write to it in a private chat, or add it to a group and mention it: it answers in the chat or the topic you wrote in. As an administrator of a channel, it posts there too. Voice notes are transcribed before it reads them, photos and files reach it as attachments.'::text)
    ),
    enabled = true,
    updated_at = now()
where slug = 'telegram-pro';

update public.services
set manifest = replace(
        replace(manifest::text, '# Telegram Pro', '# Telegram'),
        'You can only write to a chat that wrote to you first or added you.',
        'You can only write to a chat that wrote to you first or added you, and to a channel that made you an administrator.'
    )::jsonb
where slug = 'telegram-pro';

update public.services as merged
set icon = classic.icon
from public.services as classic
where merged.icon is null
  and (merged.slug, classic.slug) in (('slack-pro', 'slack'), ('telegram-pro', 'telegram'));

update public.services set replaced_by = 'slack-pro' where slug = 'slack';
update public.services set replaced_by = 'telegram-pro' where slug = 'telegram';
