import { handleOrganizationMcp } from '@/ee/lib/organization-api/mcp'

export const dynamic = 'force-dynamic'

export async function POST(req: Request): Promise<Response> {
    return handleOrganizationMcp(req)
}
