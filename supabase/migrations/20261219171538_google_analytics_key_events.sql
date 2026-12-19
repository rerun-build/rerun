-- A customer wanted their coworker to propose a change to a Google Analytics Key Event and make it only once
-- they approved it (RER-1413). The connector, read only until now, may mark an event as a Key Event or unmark
-- one; Google has no update, so a new counting method or default value is a delete, then a create. Both need
-- the analytics.edit scope, which a release task adds to the auth configs before applying this migration: an
-- account connected before then asks to reconnect on its first change. A skill already copied to a coworker
-- changes when it is next compiled; until then the Composio proxy gives the rule with the tool.
update public.services
   set summary = $m$Query GA4 traffic, conversions and realtime reports, and manage Key Events.$m$,
       manifest = jsonb_set(
         jsonb_set(
           jsonb_set(
             manifest,
             '{authMethods,0,composio,allowedTools}',
             (manifest #> '{authMethods,0,composio,allowedTools}') || '["GOOGLE_ANALYTICS_GET_KEY_EVENT", "GOOGLE_ANALYTICS_CREATE_KEY_EVENT", "GOOGLE_ANALYTICS_DELETE_KEY_EVENT"]'::jsonb
           ),
           '{skills,0,body}',
           to_jsonb(replace(
             manifest #>> '{skills,0,body}',
             $old$This connector is read-only. Report the date range and property alongside any figure you give.$old$,
             $new$This connector reads and changes nothing but Key Events. Report the date range and property alongside any figure you give.

## Key Events
- Read them first with GOOGLE_ANALYTICS_LIST_KEY_EVENTS (`parent`: `properties/<id>`), or one with GOOGLE_ANALYTICS_GET_KEY_EVENT.
- Mark an event as a Key Event with GOOGLE_ANALYTICS_CREATE_KEY_EVENT (`eventName`, `countingMethod` ONCE_PER_EVENT or ONCE_PER_SESSION, optional `defaultValue` with `numericValue` and `currencyCode`). Unmark one with GOOGLE_ANALYTICS_DELETE_KEY_EVENT (its `name`, `properties/<id>/keyEvents/<id>`); only a Key Event whose `deletable` is true can be. There is no update: a new counting method or default value is a delete, then a create.
- Before any change, call `request_approval` with one approval per Key Event: the event, its current setting and the new one. Apply only what the user approved.
- A deletion cannot be undone: confirm it a second time.
- Then list the Key Events again and report the new settings.$new$
           ))
         ),
         '{description}',
         to_jsonb(replace(manifest ->> 'description', $old$run reports on traffic, conversions, funnels and realtime activity.$old$, $new$run reports on traffic, conversions, funnels and realtime activity, and mark or unmark Key Events once you approved each change.$new$))
       ) || jsonb_build_object('summary', $m$Query GA4 traffic, conversions and realtime reports, and manage Key Events.$m$::text),
       updated_at = now()
 where slug = 'google-analytics'
   and manifest #>> '{authMethods,0,composio,toolkit}' = 'google_analytics'
   and manifest #>> '{skills,0,name}' = 'google-analytics-usage'
   and not (manifest #> '{authMethods,0,composio,allowedTools}') ? 'GOOGLE_ANALYTICS_CREATE_KEY_EVENT'
   and position($old$This connector is read-only. Report the date range and property alongside any figure you give.$old$ in manifest #>> '{skills,0,body}') > 0;
