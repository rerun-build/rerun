-- Where a key of the organization API was made (RER-2021), so its row in the console can say it: typed in
-- the console, granted to an AI app that signed in (`mcp`), or handed over by the setup prompt. Null for
-- the keys made before. `client_name` is the name the AI app gave when it signed in.
alter table public.organization_api_keys add column if not exists origin text;
alter table public.organization_api_keys add column if not exists client_name text;

alter table public.organization_api_keys drop constraint if exists organization_api_keys_origin_check;
alter table public.organization_api_keys add constraint organization_api_keys_origin_check check (origin in ('console', 'mcp', 'agent_setup'));

alter table public.organization_api_keys drop constraint if exists organization_api_keys_client_name_check;
alter table public.organization_api_keys add constraint organization_api_keys_client_name_check check (char_length(client_name) <= 60);
