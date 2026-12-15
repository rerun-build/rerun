-- Composio sends the Customer ID typed when Google Ads was connected as the login-customer-id of every call:
-- a connection reaches that account and, when it is a manager (MCC), the accounts under it, nothing else.
-- An agency that typed a client's ID got 403 USER_PERMISSION_DENIED on its manager and every other client,
-- and its coworker told it to add a login on each client account (RER-1165). The skill now finds the
-- account the connection reaches first, and sends the user back to reconnect with the manager's ID. A skill
-- already copied to a coworker or a Vault entry changes when it is next compiled.
update public.services
   set manifest = jsonb_set(
         manifest,
         '{skills,0,body}',
         to_jsonb(replace(replace(
           manifest #>> '{skills,0,body}',
           $old$- Start with GOOGLEADS_LIST_ACCESSIBLE_CUSTOMERS, and GOOGLEADS_LIST_SUB_ACCOUNTS for a manager (MCC) account, to know which account you work on.$old$,
           $new$- Start with `GOOGLEADS_SEARCH_GAQL` without `customer_id`: `SELECT customer.id, customer.descriptive_name, customer.manager FROM customer`. That is the account whose ID was entered as Customer ID when Google Ads was connected: the connection reaches it and, when it is a manager (MCC), the accounts under it (GOOGLEADS_LIST_SUB_ACCOUNTS), nothing else.$new$),
           $old$- Pass `customer_id` (10 digits, no dashes) on every call, and name the account in your answer.$old$,
           $new$- Pass `customer_id` (10 digits, no dashes) on every call, and name the account in your answer.
- Another account answers 403 USER_PERMISSION_DENIED: ask the user to reconnect Google Ads and enter the manager (MCC) account's ID as Customer ID, or to connect another Google Ads account for an account outside that manager. Never ask them to add a login to each client account.$new$
         ))
       ),
       updated_at = now()
 where slug = 'google-ads'
   and manifest #>> '{skills,0,name}' = 'google-ads-usage'
   and position($old$- Start with GOOGLEADS_LIST_ACCESSIBLE_CUSTOMERS, and GOOGLEADS_LIST_SUB_ACCOUNTS for a manager (MCC) account, to know which account you work on.$old$ in manifest #>> '{skills,0,body}') > 0;
