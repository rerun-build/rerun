-- Google renamed Maps Grounding Lite to Maps Experience agent tools (same service, mapstools.googleapis.com):
-- the old name is no longer in the Cloud Console's library, so the key's help names the new one and links to it.
-- The guard on the old name keeps a second run from adding the new tool line twice; a manifest with no skill body
-- or no description is left alone, since jsonb_set would turn it into null.
update public.services
set manifest = jsonb_set(
    jsonb_set(
        jsonb_set(
            manifest,
            '{inputs,0,help}',
            to_jsonb('Enable Maps Experience agent tools in Google Cloud Console (https://console.cloud.google.com/apis/library/mapstools.googleapis.com), then create an API key under Credentials. The API must be enabled on both the project and the key.'::text)
        ),
        '{skills,0,body}',
        to_jsonb(replace(
            replace(manifest->'skills'->0->>'body', '# Google Maps (Maps Grounding Lite)', '# Google Maps (Maps Experience agent tools)'),
            E'- `compute_routes` — distance and duration between an origin and a destination, DRIVE or WALK.\n',
            E'- `compute_routes` — distance and duration between an origin and a destination, DRIVE or WALK.\n- `search_along_route` — find places along the route between an origin and a destination. Billed at the Pro rate.\n'
        ))
    ),
    '{description}',
    to_jsonb(replace(
        replace(manifest->>'description', 'Maps Grounding Lite MCP server', 'Maps Experience agent tools MCP server'),
        'the Maps Grounding Lite API enabled',
        'Maps Experience agent tools enabled'
    ))
), updated_at = now()
where slug = 'google-maps'
  and manifest->'inputs'->0->>'key' = 'api_key'
  and manifest->'skills'->0->>'body' is not null
  and manifest->>'description' is not null
  and manifest::text like '%Grounding Lite%';
