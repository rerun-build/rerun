-- Atlassian's v1 MCP server only has Jira and Confluence, while the Atlassian app promises Bitbucket: a customer
-- connected it to review two repositories and got no tool to read them (RER-1606). Bitbucket's tools are on the v2
-- server, behind its discover and execute tools. Not `?tools=all`, which lists them flat: 308 tools, 640 KB of
-- schemas, sent whole to the coworkers whose CLI dials the server (Codex, Gemini, Kimi). The Jira app runs the same
-- server. An app installed before keeps the address it was installed with, until it is installed again.
-- Re-runnable: every value is set, and the skill line is replaced only while it is the old one.
update public.services
   set manifest = jsonb_set(
         jsonb_set(
           jsonb_set(
             jsonb_set(
               manifest,
               '{authMethods,0,mcpServers,0,url}',
               to_jsonb('https://mcp.atlassian.com/v2/mcp'::text)
             ),
             '{authMethods,1,mcpServers,0,url}',
             to_jsonb('https://mcp.atlassian.com/v2/mcp'::text)
           ),
           '{description}',
           to_jsonb(replace(manifest->>'description', 'https://mcp.atlassian.com/v1/mcp', 'https://mcp.atlassian.com/v2/mcp'))
         ),
         '{skills,0,body}',
         to_jsonb(replace(
           manifest#>>'{skills,0,body}',
           E'- Look up Bitbucket content and repository information.\n',
           E'- Look up Bitbucket content and repository information: repositories, files, commits and pull requests.\n\nThe Bitbucket tools are not in your tool list: find one with the server''s `discover` tool, then run it with the execute tool its result names (`executeRead` for a read, `executeWrite` for a change). They only appear when the Bitbucket workspace is linked to your Atlassian organization and was picked at sign-in. Without them, ask the user to link it in Atlassian administration, then reconnect the app.\n'
         ))
       )
 where slug = 'atlassian';

update public.services
   set manifest = jsonb_set(manifest, '{mcpServers,0,url}', to_jsonb('https://mcp.atlassian.com/v2/mcp'::text))
 where slug = 'jira';
