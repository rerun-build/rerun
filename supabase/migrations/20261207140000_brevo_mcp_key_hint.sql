-- Brevo's MCP server reads a dedicated MCP key, base64 JSON that starts with eyJ, and refuses a classic
-- xkeysib- REST key as an unknown session. The setup card showed xkeysib-… as the placeholder, which sent
-- people toward the key that cannot work (RER-834). The hub reads the manifest on every setup card.
update public.services
   set manifest = jsonb_set(
         jsonb_set(manifest, '{inputs,0,placeholder}', to_jsonb('eyJ…'::text)),
         '{inputs,0,help}',
         to_jsonb('In Brevo: account menu → Settings → SMTP & API → API Keys & MCP → Generate a new API key with **Create MCP server API key** turned on. Paste that MCP key (it starts with `eyJ`), not the classic `xkeysib-` key. It is shown only once.'::text)
       ),
       updated_at = now()
 where slug = 'brevo'
   and manifest #>> '{inputs,0,key}' = 'BREVO_MCP_TOKEN';
