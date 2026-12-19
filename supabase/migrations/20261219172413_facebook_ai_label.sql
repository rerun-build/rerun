-- The Facebook app publishes reels (facebook_create_reel) and puts Facebook's "AI info" label on a
-- post or a reel (isAiGenerated): its skill teaches when, and its description says so. A coworker
-- gets it when its services are next compiled.
-- Re-runnable: a manifest already rewritten is left alone.
update public.services
   set manifest = jsonb_set(
         jsonb_set(
           manifest,
           '{skills,0,body}',
           to_jsonb(replace(replace(replace(
             manifest->'skills'->0->>'body',
             '- Video: facebook_create_video_post, from a public video URL.',
             '- Video: facebook_create_video_post, from a public video URL. Reel: facebook_create_reel, from a public vertical video URL.'
           ),
             '- Scheduling: pass `scheduledAt` (10 minutes to 30 days ahead) to any create tool.',
             '- Scheduling: pass `scheduledAt` (10 minutes to 30 days ahead, 29 for a reel) to any create tool.'
           ),
             '- Edit with facebook_update_post, remove with facebook_delete_post.',
             '- Edit with facebook_update_post, remove with facebook_delete_post.' || E'\n' ||
               '- AI label: pass `isAiGenerated: true` to a create tool when the image or video was made or realistically edited with AI. Meta requires its "AI info" label there and may stop recommending a post without it. A video made with AI goes out as a reel when it fits one (vertical 9:16, 3 to 90 seconds). Otherwise publish it with facebook_create_video_post, find its post with facebook_list_posts and add the label with facebook_update_post. facebook_update_post adds or removes the label on an existing post. When a create tool returns aiLabel.applied false, the post exists: add the label with facebook_update_post, never publish it again. Facebook does not report the label back when reading a post.'
           ))
         ),
         '{description}',
         to_jsonb(replace(
           manifest->>'description',
           'publish text, photo, multi-photo and video posts, schedule and reschedule them,',
           'publish text, photo, multi-photo and video posts and reels, label them as made with AI, schedule and reschedule them,'
         ))
       ),
       updated_at = now()
 where slug = 'facebook'
   and manifest->'skills'->0->>'name' = 'facebook-pages-usage'
   and position('facebook_create_reel' in manifest->'skills'->0->>'body') = 0;
