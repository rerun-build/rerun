-- A carousel of one Instagram account kept failing with "Invalid parameter" (RER-945). Every failed call
-- carried two things the carousels that went through never did: as ig_user_id, the id GET_USER_INFO
-- returns (app-scoped for an account connected through Instagram Login, not the professional account
-- id), which the skill told the coworker to reuse; and share_to_feed, which Meta reads on Reels only.
-- The skill now passes "me" and leaves share_to_feed out of a carousel. A skill already copied to a
-- coworker or a Vault entry changes when it is next compiled.
update public.services
   set manifest = jsonb_set(
         manifest,
         '{skills,0,body}',
         to_jsonb(replace(replace(
           manifest #>> '{skills,0,body}',
           $old$Call `instagram_INSTAGRAM_GET_USER_INFO` with `ig_user_id: "me"` first: most tools need the numeric account id it returns as `ig_user_id`.$old$,
           $new$Pass `ig_user_id: "me"` to every tool that asks for it, never the `id` that `instagram_INSTAGRAM_GET_USER_INFO` returns: that one is app-scoped, not the account id the publishing tools expect.$new$),
           $old$`instagram_INSTAGRAM_CREATE_CAROUSEL_CONTAINER` with `child_image_urls` / `child_video_urls` and the caption.$old$,
           $new$`instagram_INSTAGRAM_CREATE_CAROUSEL_CONTAINER` with `child_image_urls` / `child_video_urls` and the caption. Never pass `share_to_feed`: it is for Reels only.$new$
         ))
       ),
       updated_at = now()
 where slug = 'instagram'
   and manifest #>> '{skills,0,name}' = 'instagram-usage'
   and position($old$Call `instagram_INSTAGRAM_GET_USER_INFO` with `ig_user_id: "me"` first: most tools need the numeric account id it returns as `ig_user_id`.$old$ in manifest #>> '{skills,0,body}') > 0
   and position($old$`instagram_INSTAGRAM_CREATE_CAROUSEL_CONTAINER` with `child_image_urls` / `child_video_urls` and the caption.$old$ in manifest #>> '{skills,0,body}') > 0;
