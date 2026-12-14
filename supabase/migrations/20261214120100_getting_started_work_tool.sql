-- A work tool connected to a coworker (an app of the Vault, LinkedIn or WhatsApp, Slack) is a step of
-- the getting-started checklist. The rows are written by the hub where the connection lands.
alter table public.workspace_getting_started drop constraint if exists workspace_getting_started_item_check;
alter table public.workspace_getting_started add constraint workspace_getting_started_item_check
    check (item in ('first_agent', 'ai_provider', 'work_tool', 'invite', 'schedule', 'payment_method', 'reward', 'dismissed'));

-- LinkedIn, WhatsApp and Slack connected before the step existed. An app of the Vault lives on the
-- workspace's machine, out of reach here: it ticks the step the next time one is connected.
insert into public.workspace_getting_started (workspace_id, item)
select distinct workspace_id, 'work_tool' from public.app_connections where status = 'connected'
on conflict do nothing;
