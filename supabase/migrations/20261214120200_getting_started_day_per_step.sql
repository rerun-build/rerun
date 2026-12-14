-- A trial day for each of three steps (an AI plugged in, a work tool connected, a teammate invited)
-- instead of three days for finishing the whole list. Each day is claimed by its own row before
-- Stripe is asked to add it, so two tabs add it once. `reward` stays for the workspaces that won the
-- former three days.
alter table public.workspace_getting_started drop constraint if exists workspace_getting_started_item_check;
alter table public.workspace_getting_started add constraint workspace_getting_started_item_check
    check (item in ('first_agent', 'ai_provider', 'work_tool', 'invite', 'schedule', 'payment_method', 'reward', 'reward_ai_provider', 'reward_work_tool', 'reward_invite', 'dismissed'));
