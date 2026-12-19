import { MCP_CHATGPT_PATH } from '@/lib/mcp/connect'
import { oauthJson, oauthPreflight, protectedResourceMetadata } from '@/lib/mcp/oauth-server'
import { requestOrigin } from '@/lib/request-host'

export const dynamic = 'force-dynamic'

export function GET(req: Request): Response {
    return oauthJson(protectedResourceMetadata(requestOrigin(req.headers), 'account', MCP_CHATGPT_PATH))
}

export const OPTIONS = oauthPreflight
