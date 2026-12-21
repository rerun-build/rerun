-- X connects through Rerun's own X app (RER-1478): the user signs in to their account, Rerun calls the
-- X API for the coworker (/api/mcp/managed/x) and, on Rerun Cloud, bills each call on the workspace's
-- Rerun credit. It asks before posting until the user turns that off on the connection. The read-only
-- Bearer token stays as a second way in. A coworker gets it when its services are next compiled.
-- `supabase/seed.sql` holds the same row, for a database built from scratch.
-- Re-runnable: a manifest that already lists its methods is left alone.
update public.services
   set summary = 'Post, reply and send messages from your X account, and read your mentions.',
       manifest = (manifest - 'inputs' - 'mcpServers' - 'envKeys') || jsonb_build_object(
         'summary', 'Post, reply and send messages from your X account, and read your mentions.',
         'description', 'Connect your own X account through Rerun''s X app: the coworker posts (with images), replies, deletes its posts, sends direct messages and reads your mentions, posts and messages. On Rerun Cloud, each call is billed on the Rerun credit at the X API price. By default the coworker asks before anything it posts or sends. A read-only X Bearer token is the other way in.',
         'multiInstance', true,
         'authMethods', jsonb_build_array(
           jsonb_build_object(
             'id', 'managed',
             'kind', 'managed',
             'label', 'Connect with X',
             'recommended', true,
             'inputs', '[]'::jsonb,
             'envKeys', '[]'::jsonb,
             'managed', jsonb_build_object('provider', 'x'),
             'mcpServers', jsonb_build_array(jsonb_build_object(
               'name', 'x',
               'transport', 'http',
               'url', '${RERUN_HUB_BASE_URL}/api/mcp/managed/x',
               'args', '[]'::jsonb,
               'env', '{}'::jsonb,
               'headers', jsonb_build_object('x-rerun-key', '${RERUN_API_KEY}', 'x-rerun-agent', '${agent.id}'),
               'askBeforeWriting', true
             ))
           ),
           jsonb_build_object(
             'id', 'key',
             'kind', 'key',
             'label', 'Read-only Bearer token',
             'recommended', false,
             'inputs', coalesce(manifest->'inputs', '[]'::jsonb),
             'envKeys', coalesce(manifest->'envKeys', '[]'::jsonb),
             'mcpServers', coalesce(manifest->'mcpServers', '[]'::jsonb)
           )
         ),
         'skills', jsonb_build_array(jsonb_build_object(
           'name', 'x-usage',
           'description', 'How to use the X (Twitter) tools',
           'body', E'# X (Twitter)\n\n'
             || E'## Connected with X (tools x_*)\n'
             || E'The user''s own account, through Rerun''s X app. When a tool states a price, each call costs Rerun credit.\n'
             || E'- Who you act as: x_get_me. An account by @username: x_get_user (its id is what x_send_dm needs).\n'
             || E'- Publish: x_create_post, with replyToPostId to answer and imageUrls for up to 4 images (publish a file of the shared folder with rerun_hub_publish_file first, then pass its fileUrl). Quoting a post is not available.\n'
             || E'- X bills a post with a link about 13 times more, and counts any web address, even a bare domain: leave links out unless the user wants one.\n'
             || E'- Read: x_list_mentions and x_list_my_posts (pass sinceId with the newest id you already read, so nothing is billed twice), x_get_post, x_list_dms. Ask for the few results you need.\n'
             || E'- Ask before posting: when the user keeps it on, a post, a reply, a message or a deletion runs only after request_approval, once per yes. The refusal gives the card''s detail: copy it word for word, end your turn, then call the same tool again with the same arguments.\n'
             || E'- A call refused because the Rerun credit is used up: tell the user to top it up in Settings > Billing.\n'
             || E'- Public X data about anyone else (profiles, search): paid data, when it is available, is cheaper.\n\n'
             || E'## Read-only Bearer token\n'
             || E'X''s hosted MCP server (https://api.x.com/mcp) with an app-only token from the X Developer Portal: search posts, look up users and posts, trends. It cannot post nor read messages.'
         ))
       ),
       updated_at = now()
 where slug = 'x'
   and not (manifest ? 'authMethods');
