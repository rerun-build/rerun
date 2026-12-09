-- A coworker connected to Gmail lists the addresses the account can send from and sends a new email
-- from a verified alias (RER-868). The connection already holds the full mail scope, so no account
-- has to be connected again. The hub reads allowedTools on every call; the skill reaches a coworker
-- when its services are next compiled.
update public.services
   set manifest = jsonb_set(
         manifest,
         '{authMethods,0,composio,allowedTools}',
         (manifest #> '{authMethods,0,composio,allowedTools}') || '["GMAIL_LIST_SEND_AS"]'::jsonb
       ),
       updated_at = now()
 where slug = 'gmail'
   and manifest #>> '{authMethods,0,composio,toolkit}' = 'gmail'
   and not (manifest #> '{authMethods,0,composio,allowedTools}') ? 'GMAIL_LIST_SEND_AS';

update public.services
   set manifest = jsonb_set(
         manifest,
         '{skills,0,body}',
         to_jsonb(replace(
           manifest #>> '{skills,0,body}',
           E'Always confirm recipients before sending.\n\n',
           E'Always confirm recipients before sending.\n\n' ||
             $s$GMAIL_LIST_SEND_AS lists the addresses the account can send from: the main one (`isPrimary`), the default one (`isDefault`) and its aliases, an alias sending only once its `verificationStatus` is `accepted`. To send a new email from an alias, pass it as `from_email` to GMAIL_SEND_EMAIL; an address that is not verified is refused and nothing is sent. Replies, forwards and drafts always leave from the default address. When the user asks to answer from the alias a message reached (read its To, Cc and Delivered-To), or wants to review the answer before it leaves, write it as a draft in its thread (GMAIL_CREATE_EMAIL_DRAFT with `thread_id`) and tell the user to pick that alias in Gmail's From field before sending. Otherwise reply with GMAIL_REPLY_TO_THREAD as usual; if the message had reached an alias, say the reply left from the default address.$s$ || E'\n\n'
         ))
       ),
       updated_at = now()
 where slug = 'gmail'
   and manifest #>> '{skills,0,name}' = 'gmail-usage'
   and position('GMAIL_LIST_SEND_AS' in manifest #>> '{skills,0,body}') = 0;
