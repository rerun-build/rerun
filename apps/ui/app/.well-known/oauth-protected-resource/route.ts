import { requestOrigin } from '@/lib/request-host'
import { oauthJson, oauthPreflight, protectedResourceMetadata } from '@/lib/mcp/oauth-server'

export const dynamic = 'force-dynamic'

// The root answers for the account MCP, so a client that looks there finds the same answer as the one
// that appends its path. The organization MCP has its own, at its path.
export function GET(req: Request): Response {
    return oauthJson(protectedResourceMetadata(requestOrigin(req.headers)))
}

export const OPTIONS = oauthPreflight
