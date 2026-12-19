-- A customer checked the quality of their Meta tracking by hand in Events Manager, and wanted their coworker
-- connected without any right to change a campaign (RER-1413). Meta Ads now runs Rerun's fork of
-- meta-ads-mcp-server, which also reads Pixels and datasets: event stats by source (Conversions API status),
-- Event Match Quality and deduplication. The connection is either read and write, the method every install
-- already uses (`default`), or read only, which leaves the write tools out. An install picks the new server and
-- skill when its services are next compiled.
update public.services
   set summary = $m$Manage Facebook & Instagram ads and check Pixel and Conversions API tracking.$m$,
       manifest = (manifest - 'inputs' - 'mcpServers' - 'envKeys') || jsonb_build_object(
         'summary', $m$Manage Facebook & Instagram ads and check Pixel and Conversions API tracking.$m$::text,
         'description', $d$Runs meta-ads-mcp-server (Node) against the Meta Marketing API using a Meta access token. Lets the agent read campaign performance, Pixel events, Event Match Quality, deduplication and Conversions API status and, unless connected read only, manage campaigns, ad sets, ads and audiences.$d$::text,
         'authMethods', jsonb_build_array(
           jsonb_build_object(
             'id', 'default', 'label', 'Read and write', 'kind', 'key', 'recommended', true,
             'inputs', manifest -> 'inputs', 'envKeys', '[]'::jsonb,
             'mcpServers', jsonb_build_array(jsonb_set(manifest #> '{mcpServers,0}', '{args}', '["-y", "github:Rerun-build/meta-ads-mcp-server#v1.5.1-rerun.1"]'::jsonb))
           ),
           jsonb_build_object(
             'id', 'read-only', 'label', 'Read only', 'kind', 'key',
             'inputs', jsonb_set(manifest -> 'inputs', '{0,help}', to_jsonb($h$Token with `ads_read` only. Generate a System User token in business.facebook.com → Business settings → Users → System users (no expiry), with access to your ad accounts and datasets.$h$::text)), 'envKeys', '[]'::jsonb,
             'mcpServers', jsonb_build_array(jsonb_set(manifest #> '{mcpServers,0}', '{args}', '["-y", "github:Rerun-build/meta-ads-mcp-server#v1.5.1-rerun.1"]'::jsonb) #- '{env,META_ADS_ENABLE_WRITE_TOOLS}')
           )
         ),
         'skills', jsonb_set(manifest -> 'skills', '{0}', (manifest #> '{skills,0}') || jsonb_build_object(
           'description', $sd$How to use Meta Ads tools: campaigns, insights, and Pixel, Event Match Quality and Conversions API checks$sd$::text,
           'body', $s$# Meta Ads

Use the Meta Ads tools to report on and manage Facebook & Instagram advertising via the Meta Marketing API.

## Usage
- Pull reporting/insights before proposing changes; always state the ad account and date range you are reading.
- For campaign/ad set/ad edits and budget changes, confirm the exact target and the change with the user before writing.
- Never publish, pause, resume, or change spend without the user's explicit go-ahead.
- With no create, update, pause or delete tool in your list, this connection is read only: say so and give the user the change to make in Ads Manager. Never look for another way to write.

## Tracking quality: Pixel, datasets, Conversions API
1. List the account's pixels with meta_ads_list_ad_account_pixels. A dataset ID is the pixel ID. A pixel that is_unavailable, or whose last_fired_time is old, receives no events.
2. Conversions API status: meta_ads_get_pixel_stats with aggregation `event_source` splits browser events from server events, over the last 7 days at most. No server events means the Conversions API is not set up or not sending. With `event_source: SERVER_ONLY` and aggregation `event`, list the events it sends.
3. Event Match Quality and deduplication: meta_ads_get_dataset_quality. For each event give the score out of 10 (`composite_score`), the customer information keys with low coverage (`match_key_feedback`), each diagnostic with its fix, the share of pixel events the server also sends (`event_coverage`), and for each deduplication key (event_id, external_id, fbp) the share of browser and server events carrying it (`dedupe_key_feedback`). A server event without the pixel's event_id cannot be deduplicated.
4. An empty report means the dataset receives no web events through the Conversions API. A permission error means the token's user has no access to the dataset in Business settings ("Use events dataset").
- Give the pixel's name and ID and the period with every figure.$s$::text
         ))
       ),
       updated_at = now()
 where slug = 'meta-ads'
   and coalesce(jsonb_array_length(manifest -> 'authMethods'), 0) = 0
   and manifest #> '{mcpServers,0,args}' = '["-y", "meta-ads-mcp-server"]'::jsonb
   and manifest #>> '{mcpServers,0,env,META_ADS_ENABLE_WRITE_TOOLS}' = 'true'
   and manifest #>> '{skills,0,name}' = 'meta-ads-usage';
