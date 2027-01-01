import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ADMIN, HAVRE, NORDLYS, OWNER, organizationWorld, type OrganizationWorld } from '@/ee/test/organization-world'
import { pkceChallenge } from '@/lib/oauth/pkce'
import { AUTHORIZATION_CODE_TTL_MS, exchangeAuthorizationCode, registerClient } from '@/lib/mcp/oauth-server'
import { withServiceRole } from '@/test/service-role'

const mocks = vi.hoisted(() => ({ readSettledUser: vi.fn(), hostOrganization: null as string | null }))

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/supabase/server', () => ({ createClient: vi.fn(async () => ({})) }))
vi.mock('@/lib/auth/two-step/gate', () => ({ readSettledUser: mocks.readSettledUser }))
vi.mock('@/lib/brand/server', () => ({ getBrand: async () => ({ organizationId: mocks.hostOrganization }) }))
vi.mock('@rerun/cloud/organizations', () => ({ ORGANIZATIONS_ENABLED: true }))

const { approveOrganizationMcpAuthorization } = await import('./actions')

const CALLBACK = 'https://claude.ai/api/mcp/auth_callback'
const VERIFIER = 'v'.repeat(43)

let world: OrganizationWorld

function authorization() {
    const registered = registerClient({ client_name: 'Claude', redirect_uris: [CALLBACK] })
    if (!registered.ok) throw new Error('registration refused')
    return { clientId: registered.registration.client_id as string, redirectUri: CALLBACK, state: 'xyz', codeChallenge: pkceChallenge(VERIFIER) }
}

const signIn = (userId: string) => mocks.readSettledUser.mockResolvedValue({ id: userId, email: 'me@nordlys.test', is_anonymous: false })

describe('approveOrganizationMcpAuthorization', () => {
    beforeEach(() => {
        vi.stubEnv('MOBILE_OAUTH_TICKET_SECRET', 'test-secret')
        mocks.hostOrganization = null
        world = organizationWorld()
        withServiceRole(world)
        signIn(OWNER)
    })

    afterEach(() => {
        vi.unstubAllEnvs()
    })

    it('issues a pending key of the organization, named after the client, that the code settles once', async () => {
        const consent = authorization()
        const result = await approveOrganizationMcpAuthorization(consent, NORDLYS, 'write')
        if (!result.ok) throw new Error(result.error)

        const back = new URL(result.redirectTo)
        expect(back.searchParams.get('state')).toBe('xyz')
        const [key] = world.rows('organization_api_keys')
        expect(key).toMatchObject({ organization_id: NORDLYS, name: 'Claude', access: 'write', created_by: OWNER, origin: 'mcp', client_name: 'Claude' })
        expect(Date.parse(String(key.expires_at)) - Date.now()).toBeLessThanOrEqual(AUTHORIZATION_CODE_TTL_MS)

        const form = new URLSearchParams({ grant_type: 'authorization_code', code: back.searchParams.get('code')!, client_id: consent.clientId, redirect_uri: CALLBACK, code_verifier: VERIFIER })
        await expect(exchangeAuthorizationCode(form)).resolves.toMatchObject({ ok: true, token: { access_token: expect.stringMatching(/^rko_/) } })
        expect(world.rows('organization_api_keys')[0].expires_at).toBeNull()
    })

    it('refuses an admin of the organization, and an organization the person is not in', async () => {
        signIn(ADMIN)
        await expect(approveOrganizationMcpAuthorization(authorization(), NORDLYS, 'write')).resolves.toMatchObject({ ok: false, code: 'organizationOwnerOnly' })
        signIn(OWNER)
        await expect(approveOrganizationMcpAuthorization(authorization(), HAVRE, 'write')).resolves.toMatchObject({ ok: false })
        expect(world.rows('organization_api_keys')).toEqual([])
    })

    it('refuses another organization than the one whose host the screen is on', async () => {
        mocks.hostOrganization = HAVRE
        await expect(approveOrganizationMcpAuthorization(authorization(), NORDLYS, 'write')).resolves.toMatchObject({ ok: false })
        expect(world.rows('organization_api_keys')).toEqual([])
    })

    it('refuses a request it did not show, and a person signed out', async () => {
        await expect(approveOrganizationMcpAuthorization({ ...authorization(), redirectUri: 'https://evil.example/cb' }, NORDLYS, 'write')).resolves.toMatchObject({ ok: false, code: 'mcpAuthorizationInvalid' })
        mocks.readSettledUser.mockResolvedValue(null)
        await expect(approveOrganizationMcpAuthorization(authorization(), NORDLYS, 'write')).resolves.toMatchObject({ ok: false, code: 'notAuthenticated' })
    })
})
