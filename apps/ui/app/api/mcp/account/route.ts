import { handleAccountMcp } from '@/lib/mcp/account-rpc'
import { bearerToken } from '@/lib/secure-compare'

export const dynamic = 'force-dynamic'

export async function POST(req: Request): Promise<Response> {
    return handleAccountMcp(req, bearerToken(req))
}
