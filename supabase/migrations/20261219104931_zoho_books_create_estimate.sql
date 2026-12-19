-- A coworker connected to Zoho Books read and updated estimates but could not create one, so a customer had to
-- open an empty quote by hand before it filled it in (RER-1414). It now creates a draft estimate, from an
-- invoice or from scratch. The hub reads allowedTools on every call; the skill reaches a coworker when its
-- services are next compiled.
update public.services
   set manifest = jsonb_set(
         jsonb_set(
           jsonb_set(
             manifest,
             '{authMethods,0,composio,allowedTools}',
             (manifest #> '{authMethods,0,composio,allowedTools}') || '["ZOHO_BOOKS_CREATE_ESTIMATE"]'::jsonb
           ),
           '{skills,0,body}',
           to_jsonb(replace(
             manifest #>> '{skills,0,body}',
             $old$Estimates, sales orders and purchase orders can be read and updated but not created with these tools. Nothing can be deleted.$old$,
             $new$Create an estimate (a quote) with ZOHO_BOOKS_CREATE_ESTIMATE: it starts as a draft and nothing is sent. To base it on an invoice, read it with ZOHO_BOOKS_GET_INVOICE and reuse its `customer_id` and each line (`item_id` or `name`, `description`, `rate`, `quantity`, `tax_id`), changing only what the user asked. A line is booked to the income account of its item: for a given account, find the item with ZOHO_BOOKS_LIST_ITEMS filtered by `account_id`, or create one with ZOHO_BOOKS_CREATE_ITEM and `sales_account_id`. A discount or tax-inclusive prices cannot be set at creation: set `discount`, `discount_type` or `is_inclusive_tax` next with ZOHO_BOOKS_UPDATE_ESTIMATE. Then read the estimate back with ZOHO_BOOKS_GET_ESTIMATE, give its number, tax and total, and say so when the total differs from the invoice's.

Sales orders and purchase orders can be read and updated but not created with these tools. Nothing can be deleted.$new$
           ))
         ),
         '{description}',
         to_jsonb(replace(manifest ->> 'description', $old$create, send and chase invoices, record payments$old$, $new$create, send and chase invoices, draft estimates, record payments$new$))
       ),
       updated_at = now()
 where slug = 'zoho-books'
   and manifest #>> '{authMethods,0,composio,toolkit}' = 'zoho_books'
   and manifest #>> '{skills,0,name}' = 'zoho-books-usage'
   and not (manifest #> '{authMethods,0,composio,allowedTools}') ? 'ZOHO_BOOKS_CREATE_ESTIMATE'
   and position($old$Estimates, sales orders and purchase orders can be read and updated but not created$old$ in manifest #>> '{skills,0,body}') > 0;
