-- Tarkle native App Library connector (remote Streamable HTTP MCP + OAuth / API key + skill).
-- Supports both first-party Tarkle (https://mcp.tarkle.tech/mcp) and Agency/Reseller white-label
-- MCP hosts (https://mcp.<yourdomain>/mcp), plus folder-scoped and read-only API keys.

insert into public.services (slug, name, category, summary, enabled, manifest)
values (
  'tarkle',
  'Tarkle',
  'productivity',
  'Cloud file storage, AI-searchable knowledge base, branded sharing links, file requests, and document tools.',
  true,
  jsonb_build_object(
    'slug', 'tarkle',
    'name', 'Tarkle',
    'category', 'productivity',
    'summary', 'Cloud file storage, AI-searchable knowledge base, branded sharing links, file requests, and document tools.',
    'description', 'Connect your Tarkle workspaces to search, read, upload, organize, and convert files, generate branded transfer links and file requests, and trigger coworker routines on uploads via webhooks. Supports OAuth sign-in, folder-scoped / read-only API keys, and white-label Agency MCP endpoints.',
    'authMethods', jsonb_build_array(
      jsonb_build_object(
        'id', 'oauth',
        'label', 'Sign in with Tarkle',
        'kind', 'oauth',
        'recommended', true,
        'inputs', '[]'::jsonb,
        'envKeys', '[]'::jsonb,
        'mcpServers', jsonb_build_array(jsonb_build_object(
          'name', 'tarkle',
          'transport', 'http',
          'url', 'https://mcp.tarkle.tech/mcp',
          'args', '[]'::jsonb,
          'env', '{}'::jsonb,
          'headers', '{}'::jsonb,
          'oauth', '{}'::jsonb
        ))
      ),
      jsonb_build_object(
        'id', 'key',
        'label', 'API key (supports folder-scoped, read-only & white-label MCP)',
        'kind', 'key',
        'recommended', false,
        'inputs', jsonb_build_array(
          jsonb_build_object(
            'key', 'TARKLE_API_KEY',
            'label', 'Tarkle API key',
            'type', 'password',
            'required', true,
            'secret', true,
            'placeholder', 'tk_...',
            'help', 'Create a key in [Settings > API](https://tarkle.tech/dashboard/settings/api). You can limit it to specific workspaces, specific folders, or read-only MCP access.'
          ),
          jsonb_build_object(
            'key', 'TARKLE_MCP_URL',
            'label', 'MCP endpoint URL',
            'type', 'url',
            'required', true,
            'secret', false,
            'placeholder', 'https://mcp.tarkle.tech/mcp',
            'help', 'Use `https://mcp.tarkle.tech/mcp`, or your Agency/Reseller white-label endpoint `https://mcp.<yourdomain>/mcp`.'
          )
        ),
        'envKeys', '[]'::jsonb,
        'mcpServers', jsonb_build_array(jsonb_build_object(
          'name', 'tarkle',
          'transport', 'http',
          'url', '${input.TARKLE_MCP_URL}',
          'args', '[]'::jsonb,
          'env', '{}'::jsonb,
          'headers', jsonb_build_object('Authorization', 'Bearer ${input.TARKLE_API_KEY}')
        ))
      )
    ),
    'skills', jsonb_build_array(jsonb_build_object(
      'name', 'tarkle-usage',
      'description', 'How to search, read, upload, organize, and share files in Tarkle',
      'body', '# Tarkle' || E'\n\n' ||
        'Tarkle is the user''s workspace file storage, knowledge base, and branded file-sharing hub.' || E'\n\n' ||
        '- Start by calling `tarkle_list_workspaces` to see which workspaces this connection can reach.' || E'\n' ||
        '- Use `tarkle_list_folders` and `tarkle_list_files` to inspect structure; if the API key is folder-scoped, root listing shows only its allowed folders.' || E'\n' ||
        '- Use `tarkle_search_files` and `tarkle_read_file` to find and read documents, or `tarkle_ask` for grounded Q&A over a workspace or folder.' || E'\n' ||
        '- Use `tarkle_upload_text`, `tarkle_upload_file`, `tarkle_upload_from_url`, or `tarkle_create_document` to save outputs back to Tarkle; for very large files, return a `tarkle_get_upload_page` link.' || E'\n' ||
        '- Use `tarkle_create_transfer` or `tarkle_create_file_request` to create branded sharing links and client upload requests.' || E'\n' ||
        '- Never guess workspace or folder IDs; always read them from Tarkle first and confirm before moving items to the recovery bin.'
    ))
  )
)
on conflict (slug) do update set
  name = excluded.name,
  category = excluded.category,
  summary = excluded.summary,
  enabled = excluded.enabled,
  manifest = excluded.manifest;
