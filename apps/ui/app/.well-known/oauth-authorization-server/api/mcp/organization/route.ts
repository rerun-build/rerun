import { requestOrigin } from '@/lib/request-host'
import { authorizationServerMetadata, oauthJson, oauthPreflight } from '@/lib/mcp/oauth-server'

export const dynamic = 'force-dynamic'

// RFC 8414 with a path: the issuer of the organization MCP is `<origin>/api/mcp/organization`.
export function GET(req: Request): Response {
    return oauthJson(authorizationServerMetadata(requestOrigin(req.headers), 'organization'))
}

export const OPTIONS = oauthPreflight
