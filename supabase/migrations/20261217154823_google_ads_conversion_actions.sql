-- A customer cleaning up the conversion actions its bid strategies count had to do it by hand: the
-- Google Ads app only read the account and prepared paused drafts (RER-1359). The coworker may now switch an
-- existing conversion action between primary and secondary, change its value or hide it, once the user approved
-- each change. A skill already copied to a coworker or a Vault entry changes when it is next compiled; until
-- then the Composio proxy gives them the rule with the tool.
update public.services
   set manifest = jsonb_set(
         jsonb_set(
           jsonb_set(
             manifest,
             '{authMethods,0,composio,allowedTools}',
             (manifest #> '{authMethods,0,composio,allowedTools}') || '["GOOGLEADS_MUTATE_CONVERSION_ACTIONS"]'::jsonb
           ),
           '{skills,0,body}',
           to_jsonb(replace(replace(
             manifest #>> '{skills,0,body}',
             $old$## Never without an explicit go-ahead$old$,
             $new$## Conversion actions
- Read them first: `SELECT conversion_action.resource_name, conversion_action.id, conversion_action.name, conversion_action.status, conversion_action.primary_for_goal, conversion_action.value_settings.default_value, conversion_action.value_settings.always_use_default_value FROM conversion_action WHERE conversion_action.status != 'REMOVED'`.
- Change only existing actions with GOOGLEADS_MUTATE_CONVERSION_ACTIONS: `update` with the `resource_name` and only the fields that change (`primary_for_goal`, `value_settings.default_value`, `value_settings.always_use_default_value`, `status` ENABLED or HIDDEN), plus a matching `update_mask`. Never create one.
- Before any change, call `request_approval` with one approval per action: its name, the current value and the new one. Apply only what the user approved.
- Run the approved operations with `validate_only: true` first, then for real, then read the actions again and report the new settings.

## Never without an explicit go-ahead$new$),
             $old$- Setting anything to ENABLED, raising a budget or a bid, or removing a campaign, ad group, ad or keyword. Confirm the exact target and change with the user first.$old$,
             $new$- Setting anything to ENABLED, raising a budget or a bid, or removing a campaign, ad group, ad or keyword. Confirm the exact target and change with the user first.
- Removing a conversion action (`remove` with its resource name): it cannot be undone, so confirm it a second time.$new$
           ))
         ),
         '{description}',
         to_jsonb(replace(manifest ->> 'description', $old$builds new campaigns and ads as paused drafts you approve in Google Ads.$old$, $new$builds new campaigns and ads as paused drafts you approve in Google Ads, and tunes conversion actions after asking you.$new$))
       ),
       updated_at = now()
 where slug = 'google-ads'
   and manifest #>> '{skills,0,name}' = 'google-ads-usage'
   and manifest #>> '{authMethods,0,kind}' = 'composio'
   and not (manifest #> '{authMethods,0,composio,allowedTools}') ? 'GOOGLEADS_MUTATE_CONVERSION_ACTIONS'
   and position($old$## Never without an explicit go-ahead$old$ in manifest #>> '{skills,0,body}') > 0;
