import { handleOrganizationRest } from '@/ee/lib/organization-api/rest'

export const dynamic = 'force-dynamic'

// The REST API of an organization: every operation of `organizationApi` (packages/contracts), its
// path and method read by the handler, its key in `Authorization: Bearer rko_…`.
const handle = (req: Request): Promise<Response> => handleOrganizationRest(req)

export { handle as DELETE, handle as GET, handle as PATCH, handle as POST, handle as PUT }
