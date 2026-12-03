import 'server-only'
import { operationParams, operationQuery, organizationApi, type OrganizationOperationName } from '@rerun/contracts'
import { z } from 'zod'

import { withAuditCall } from '@/app/api/_services/audit.service'
import { authenticateOrganizationApiKey } from '@/ee/services/organization-api-keys.service'
import { hostOrganizationId } from '@/lib/brand/request-site'
import { OrganizationApiFailure } from './errors'
import { ORGANIZATION_HANDLERS, type OrganizationApiCall, type OperationInput } from './handlers'
import { retryAfterSeconds } from './rate-limit'
import { ORGANIZATION_AUDIT_CALL } from './workspace-tools'

export type OperationParts = { params: Record<string, unknown>; query: Record<string, unknown>; body: unknown }

export const READ_ONLY_REFUSAL = 'This API key is read only. Ask an owner of the organization for a key with write access.'

// Outside production, an answer that strays from the registry is a 500 with the reason in the log: the
// tests and a local run catch it before an integration meets it.
const CHECK_CONTRACT = process.env.NODE_ENV !== 'production'

export function bearerOf(req: Request): string {
    const header = req.headers.get('authorization') ?? ''
    return header.startsWith('Bearer ') ? header.slice(7).trim() : ''
}

export type Authenticated = { call: OrganizationApiCall } | { refused: 'unauthorized' } | { refused: 'rate_limited'; retryAfter: number }

export async function authenticateCall(req: Request): Promise<Authenticated> {
    const authenticated = await authenticateOrganizationApiKey(bearerOf(req))
    if (!authenticated) return { refused: 'unauthorized' }
    // On the address of an organization, only its own keys open anything.
    const host = await hostOrganizationId()
    if (host !== null && host !== authenticated.ctx.organization.id) return { refused: 'unauthorized' }
    const retryAfter = retryAfterSeconds(authenticated.key.id)
    if (retryAfter !== null) return { refused: 'rate_limited', retryAfter }
    return { call: authenticated }
}

// One operation, whichever door it came through: the key's rights first, then each part checked with
// its own schema, then the handler.
export async function runOrganizationOperation(call: OrganizationApiCall, name: OrganizationOperationName, parts: OperationParts): Promise<unknown> {
    const op = organizationApi[name]
    if (op.access === 'write' && call.key.access === 'read') throw new OrganizationApiFailure(403, 'read_only_key', READ_ONLY_REFUSAL)
    if ('ownerOnly' in op && op.ownerOnly && call.ctx.role !== 'owner') throw new OrganizationApiFailure(403, 'forbidden', 'Only a key created by an owner of the organization can do this.')
    if (op.access === 'write' && call.ctx.organization.status !== 'active') throw new OrganizationApiFailure(403, 'organization_suspended', 'Your organization is suspended: it can read, not change anything.')

    const params = z.object(operationParams(op)).parse(parts.params)
    const query = (operationQuery(op) ?? z.object({})).parse(parts.query)
    const body = 'body' in op && op.body ? op.body.parse(parts.body ?? {}) : undefined
    const handler = ORGANIZATION_HANDLERS[name] as (call: OrganizationApiCall, input: OperationInput<OrganizationOperationName>) => Promise<unknown>
    const out = await withAuditCall(ORGANIZATION_AUDIT_CALL, () => handler(call, { params, query, body } as OperationInput<OrganizationOperationName>))

    if (CHECK_CONTRACT && op.response !== 'none') {
        const checked = op.response.safeParse(out)
        if (!checked.success) {
            console.error(`[organization-api] ${name} breaks the contract of its answer`, checked.error.issues)
            throw new Error(`${name} answered outside its contract`)
        }
    }
    return out
}
