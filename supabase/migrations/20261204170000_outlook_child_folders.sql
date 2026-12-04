-- A coworker connected to Outlook reaches the folders nested under another one, reads them, files
-- mail into them and creates subfolders (RER-652). Mail.ReadWrite is already granted, so no
-- connection has to be made again. The hub reads allowedTools on every call; the skill reaches a
-- coworker when its services are next compiled.
update public.services
   set manifest = jsonb_set(
         manifest,
         '{authMethods,0,composio,allowedTools}',
         (manifest #> '{authMethods,0,composio,allowedTools}') || '["OUTLOOK_LIST_CHILD_MAIL_FOLDERS", "OUTLOOK_CREATE_USER_MAIL_FOLDERS_CHILD_FOLDERS"]'::jsonb
       ),
       updated_at = now()
 where slug = 'outlook'
   and manifest #>> '{authMethods,0,composio,toolkit}' = 'outlook'
   and not (manifest #> '{authMethods,0,composio,allowedTools}') ? 'OUTLOOK_LIST_CHILD_MAIL_FOLDERS';

update public.services
   set manifest = jsonb_set(
         manifest,
         '{skills,0,body}',
         to_jsonb(replace(
           replace(
             manifest #>> '{skills,0,body}',
             E'OUTLOOK_ADD_MAIL_ATTACHMENT attaches a file to a draft.\n\n',
             E'OUTLOOK_ADD_MAIL_ATTACHMENT attaches a file to a draft.\n\n' ||
               $s$## Folders

OUTLOOK_LIST_MAIL_FOLDERS returns only the top-level folders. To reach a nested one, list the children of its parent with OUTLOOK_LIST_CHILD_MAIL_FOLDERS (`parent_folder_id` is the parent's id, or a well-known name such as `inbox`), one level at a time. To list every subfolder of a folder, follow `next_page_token`, passed back as `page_token`, until it is absent. For a path such as `Inbox/Marketing/Leads`, narrow each level with `filter` set to `displayName eq 'Marketing'`, then `displayName eq 'Leads'`. Reuse the id of the folder you reach as `folder` in OUTLOOK_LIST_MESSAGES or OUTLOOK_QUERY_EMAILS to read its mail, and as `destination_id` in OUTLOOK_MOVE_MESSAGE or OUTLOOK_BATCH_MOVE_MESSAGES to file into it. OUTLOOK_CREATE_USER_MAIL_FOLDERS_CHILD_FOLDERS creates a subfolder under `mailFolderId`; its `userId` is `me` or the shared mailbox address.$s$ || E'\n\n'
           ),
           'Every mail tool takes `user_id`:',
           'Every mail tool takes `user_id` (`userId` when creating a subfolder):'
         ))
       ),
       updated_at = now()
 where slug = 'outlook'
   and manifest #>> '{skills,0,name}' = 'outlook-usage'
   and position('OUTLOOK_LIST_CHILD_MAIL_FOLDERS' in manifest #>> '{skills,0,body}') = 0;
