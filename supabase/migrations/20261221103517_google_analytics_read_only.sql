-- Google Analytics is read-only again (RER-1539). The Key Events of RER-1413 need the analytics.edit scope, for which
-- Composio's Google app is not verified: once the auth configs asked for it, Google blocked every new connection,
-- reading included. The scope is gone from the auth configs, so the tools that need it leave the catalog, and the
-- skill, the description and the summary say what the connector does again. Reverses 20261219171538.
update public.services
   set summary = $m$Query GA4 traffic, conversions and realtime reports.$m$,
       manifest = jsonb_set(
         jsonb_set(
           jsonb_set(
             manifest,
             '{authMethods,0,composio,allowedTools}',
             (manifest #> '{authMethods,0,composio,allowedTools}') - 'GOOGLE_ANALYTICS_GET_KEY_EVENT' - 'GOOGLE_ANALYTICS_CREATE_KEY_EVENT' - 'GOOGLE_ANALYTICS_DELETE_KEY_EVENT'
           ),
           '{skills,0,body}',
           to_jsonb(replace(
             manifest #>> '{skills,0,body}',
             $new$This connector reads and changes nothing but Key Events. Report the date range and property alongside any figure you give.

## Key Events
- Read them first with GOOGLE_ANALYTICS_LIST_KEY_EVENTS (`parent`: `properties/<id>`), or one with GOOGLE_ANALYTICS_GET_KEY_EVENT.
- Mark an event as a Key Event with GOOGLE_ANALYTICS_CREATE_KEY_EVENT (`eventName`, `countingMethod` ONCE_PER_EVENT or ONCE_PER_SESSION, optional `defaultValue` with `numericValue` and `currencyCode`). Unmark one with GOOGLE_ANALYTICS_DELETE_KEY_EVENT (its `name`, `properties/<id>/keyEvents/<id>`); only a Key Event whose `deletable` is true can be. There is no update: a new counting method or default value is a delete, then a create.
- Before any change, call `request_approval` with one approval per Key Event: the event, its current setting and the new one. Apply only what the user approved.
- A deletion cannot be undone: confirm it a second time.
- Then list the Key Events again and report the new settings.$new$,
             $old$This connector is read-only. Report the date range and property alongside any figure you give.$old$
           ))
         ),
         '{description}',
         to_jsonb(replace(manifest ->> 'description', $new$run reports on traffic, conversions, funnels and realtime activity, and mark or unmark Key Events once you approved each change.$new$, $old$run reports on traffic, conversions, funnels and realtime activity.$old$))
       ) || jsonb_build_object('summary', $m$Query GA4 traffic, conversions and realtime reports.$m$::text),
       updated_at = now()
 where slug = 'google-analytics'
   and manifest #>> '{authMethods,0,composio,toolkit}' = 'google_analytics'
   and manifest #>> '{skills,0,name}' = 'google-analytics-usage'
   and (manifest #> '{authMethods,0,composio,allowedTools}') ? 'GOOGLE_ANALYTICS_CREATE_KEY_EVENT'
   and position($new$This connector reads and changes nothing but Key Events.$new$ in manifest #>> '{skills,0,body}') > 0;
