'use server'

import { ORGANIZATION_API_ACCESS, type OrganizationApiAccess } from '@rerun/contracts'
import { z } from 'zod'

import { AuthorizationError } from '@/app/api/_auth/errors'
import type { ConsentApproval } from '@/components/auth/McpConsentShell'
import { createOrganizationApiKey } from '@/ee/services/organization-api-keys.service'
import { organizationContextFor } from '@/ee/services/organization-context.service'
import { readSettledUser } from '@/lib/auth/two-step/gate'
import { getBrand } from '@/lib/brand/server'
import { AppError, failure, failureOf } from '@/lib/i18n/action-error'
import { MAX_KEY_NAME_LENGTH } from '@/lib/mcp/api-keys'
import { AUTHORIZATION_CODE_TTL_MS, authorizationRedirect, mintAuthorizationCode, readConsentedAuthorization, type ConsentedAuthorization } from '@/lib/mcp/oauth-server'
import { createClient } from '@/supabase/server'

// The person allowed the client on an organization they own: a key of the organization with the access
// they picked, pending until the client collects it with the code this hands back. The checks of the
// key dialog of the console are made again, on the organization named by the screen.
export async function approveOrganizationMcpAuthorization(authorization: ConsentedAuthorization, organizationId: string, access: OrganizationApiAccess): Promise<ConsentApproval> {
    try {
        const read = readConsentedAuthorization(authorization)
        if (!read.ok) return failure('mcpAuthorizationInvalid')
        const { request } = read

        const user = await readSettledUser(await createClient())
        if (!user || user.is_anonymous) return failure('notAuthenticated')

        const id = z.guid().parse(organizationId)
        const { organizationId: hostOrganization } = await getBrand()
        if (hostOrganization && hostOrganization !== id) throw new AuthorizationError()
        const ctx = await organizationContextFor(id, user.id)
        if (!ctx) throw new AuthorizationError()
        if (ctx.organization.status !== 'active') throw new AppError('organizationSuspended')

        const { key, id: keyId } = await createOrganizationApiKey(
            ctx,
            { name: request.client.name.slice(0, MAX_KEY_NAME_LENGTH), access: z.enum(ORGANIZATION_API_ACCESS).parse(access), expiresInDays: null },
            { origin: 'mcp', clientName: request.client.name, pendingUntil: new Date(Date.now() + AUTHORIZATION_CODE_TTL_MS) },
        )
        const code = mintAuthorizationCode({ audience: 'organization', keyId, key, clientId: request.clientId, redirectUri: request.redirectUri, codeChallenge: request.codeChallenge })
        return { ok: true, redirectTo: authorizationRedirect(request, { code }) }
    } catch (err) {
        return failureOf(err, 'createKeyFailed')
    }
}
