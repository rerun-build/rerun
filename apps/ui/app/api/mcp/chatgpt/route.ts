import { handleAccountMcp } from '@/lib/mcp/account-rpc'
import { bearerToken } from '@/lib/secure-compare'
import { CHATGPT_APP_TOOL_NAMES } from '@/lib/mcp/chatgpt-app'
import { MCP_CHATGPT_PATH } from '@/lib/mcp/connect'

export const dynamic = 'force-dynamic'

export async function POST(req: Request): Promise<Response> {
    return handleAccountMcp(req, bearerToken(req), { tools: CHATGPT_APP_TOOL_NAMES, resourcePath: MCP_CHATGPT_PATH })
}
