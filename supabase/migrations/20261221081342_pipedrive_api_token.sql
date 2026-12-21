-- Pipedrive's OAuth server registers only the redirect URIs of its own list, and Rerun's is not on it:
-- its sign-in ends on "not approved" (RER-1523). Its MCP server takes the personal API token in the
-- `x-api-token` header instead, so the Pipedrive app connects with that token, until Pipedrive lists
-- Rerun's redirect URI. An account added before, still waiting on its sign-in, goes back to the token
-- form the next time the Vault is read (emptyRetiredSignIns, apps/ui/lib/vault/empty-entry.ts).
-- Re-runnable: a manifest that already sends the token is left alone.
update public.services
   set manifest = jsonb_set(
         jsonb_set(
           jsonb_set(
             jsonb_set(
               manifest,
               '{inputs}',
               jsonb_build_array(jsonb_build_object(
                 'key', 'PIPEDRIVE_API_TOKEN',
                 'help', 'In Pipedrive, under **Personal preferences → API**.',
                 'type', 'password',
                 'guide', E'1. Open [Personal preferences → API](https://app.pipedrive.com/settings/api) in Pipedrive.\n2. Copy **Your personal API token**.',
                 'label', 'Pipedrive API token',
                 'secret', true,
                 'required', true
               ))
             ),
             '{mcpServers,0}',
             ((manifest->'mcpServers'->0) - 'oauth') || jsonb_build_object('headers', jsonb_build_object('x-api-token', '${input.PIPEDRIVE_API_TOKEN}'))
           ),
           '{skills,0,body}',
           to_jsonb(replace(
             manifest->'skills'->0->>'body',
             'Connection is authorized in the browser via OAuth and inherits your Pipedrive role and visibility settings.',
             'The connection uses the personal API token of a Pipedrive user and inherits that user''s role and visibility settings.'
           ))
         ),
         '{description}',
         to_jsonb(replace(
           manifest->>'description',
           'Connection is authorized in the browser via OAuth, so no API token needs to be pasted, and access respects your existing Pipedrive permissions.',
           'Connection uses your personal Pipedrive API token, and access respects your existing Pipedrive permissions.'
         ))
       ),
       updated_at = now()
 where slug = 'pipedrive'
   and manifest->'mcpServers'->0->>'url' = 'https://mcp.pipedrive.ai/mcp'
   and manifest->'skills'->0->>'name' = 'pipedrive-usage'
   and not coalesce(manifest->'mcpServers'->0->'headers' ? 'x-api-token', false);
