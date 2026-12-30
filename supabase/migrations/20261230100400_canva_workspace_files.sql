-- Canva only took a file by its public URL: a customer had to publish a PowerPoint of the workspace, then take it
-- offline again (RER-1942). Composio also has Canva's direct uploads, whose file the hub sends privately from its
-- path. They ask for the permissions the URL tools already had, so nobody reconnects. A skill already copied to a
-- coworker or a Vault entry changes when it is next compiled: until then the rule comes with the tools themselves.
update public.services
   set manifest = jsonb_set(
         manifest,
         '{authMethods,0,composio,allowedTools}',
         (manifest #> '{authMethods,0,composio,allowedTools}') || '["CANVA_CREATE_DESIGN_IMPORT_JOB", "CANVA_RETRIEVE_DESIGN_IMPORT_JOB_STATUS", "CANVA_CREATE_ASSET_UPLOAD_JOB", "CANVA_FETCH_ASSET_UPLOAD_JOB_STATUS"]'::jsonb
       ),
       updated_at = now()
 where slug = 'canva'
   and manifest #>> '{authMethods,0,composio,toolkit}' = 'canva'
   and jsonb_typeof(manifest #> '{authMethods,0,composio,allowedTools}') = 'array'
   and not (manifest #> '{authMethods,0,composio,allowedTools}') ? 'CANVA_CREATE_DESIGN_IMPORT_JOB';

update public.services
   set manifest = jsonb_set(
         jsonb_set(
           manifest,
           '{skills,0,body}',
           to_jsonb(replace(replace(
             manifest #>> '{skills,0,body}',
             $old$To place an image, first import it with CANVA_CREATE_URL_ASSET_UPLOAD_JOB (public URL in, asset id out). To turn an existing PDF, Word or PowerPoint file into a design, use CANVA_POST_URL_IMPORTS. Export with$old$,
             $new$Export with$new$),
             $old$Every job-based tool returns a job id you then poll until it finishes: CANVA_POST_EXPORTS with CANVA_GET_DESIGN_EXPORT_JOB_RESULT, CANVA_CREATE_URL_ASSET_UPLOAD_JOB$old$,
             $new$A file of your workspace or of the shared space goes straight to Canva, by its path. It stays private: never publish it nor ask for a public link.

- A PowerPoint, Word, Excel, PDF, Keynote, Photoshop or Illustrator file becomes an editable design with CANVA_CREATE_DESIGN_IMPORT_JOB (`file`, and a `title` of 50 characters at most). One file can give several designs: hand back every edit URL.
- An image or a video goes to the Canva library with CANVA_CREATE_ASSET_UPLOAD_JOB (`file`, and a `name` of 50 characters at most), which gives the asset id to place in a design.

Only a file that is already online, or one over 25 MB, goes by its URL: CANVA_POST_URL_IMPORTS for a document, CANVA_CREATE_URL_ASSET_UPLOAD_JOB for an image or a video.

Every job-based tool returns a job id you then poll until it finishes, each with its own tool: CANVA_CREATE_DESIGN_IMPORT_JOB with CANVA_RETRIEVE_DESIGN_IMPORT_JOB_STATUS, CANVA_CREATE_ASSET_UPLOAD_JOB with CANVA_FETCH_ASSET_UPLOAD_JOB_STATUS, CANVA_POST_EXPORTS with CANVA_GET_DESIGN_EXPORT_JOB_RESULT, CANVA_CREATE_URL_ASSET_UPLOAD_JOB$new$
           ))
         ),
         '{description}',
         to_jsonb(replace(manifest ->> 'description', 'import a file from a URL, export', 'import a file from your workspace or a URL, export'))
       ),
       updated_at = now()
 where slug = 'canva'
   and manifest #>> '{skills,0,name}' = 'canva-usage'
   and position($old$To place an image, first import it with CANVA_CREATE_URL_ASSET_UPLOAD_JOB (public URL in, asset id out). To turn an existing PDF, Word or PowerPoint file into a design, use CANVA_POST_URL_IMPORTS. Export with$old$ in manifest #>> '{skills,0,body}') > 0
   and position($old$Every job-based tool returns a job id you then poll until it finishes: CANVA_POST_EXPORTS with CANVA_GET_DESIGN_EXPORT_JOB_RESULT, CANVA_CREATE_URL_ASSET_UPLOAD_JOB$old$ in manifest #>> '{skills,0,body}') > 0;
