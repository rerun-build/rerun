import { requestOrigin } from '@/lib/request-host'
import { oauthJson, oauthPreflight, protectedResourceMetadata } from '@/lib/mcp/oauth-server'

export const dynamic = 'force-dynamic'

export function GET(req: Request): Response {
    return oauthJson(protectedResourceMetadata(requestOrigin(req.headers), 'organization'))
}

export const OPTIONS = oauthPreflight
