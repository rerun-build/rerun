import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { composioUserId } from '@/lib/composio/client'
import { type RegistryEntry, readRegistry, removeRegistryEntry, upsertRegistryEntry } from '@/lib/services/registry'
import { resetServiceConnection } from './service-sign-in.service'
import { uninstallService } from './services.service'

// The registry of a coworker is a file its box can write, and the hub's Composio key acts for any user:
// whatever account the file names, removing or resetting the app only revokes the coworker's own (RER-1996).
// Everything between the two routes and Composio's API is real here, only the engine and the team's activation are not.
vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: vi.fn(async () => ({ conn: {}, engineAgentId: 'engine-agent' })) }))
vi.mock('@/lib/services/registry', async importOriginal => ({
    ...(await importOriginal<typeof import('@/lib/services/registry')>()),
    readRegistry: vi.fn(),
    upsertRegistryEntry: vi.fn(),
    removeRegistryEntry: vi.fn(),
}))
vi.mock('@/lib/services/team-activation', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/services/team-activation')>()), assertAppActivated: vi.fn() }))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), patchMcpServers: vi.fn() }))

const COWORKER = '11111111-1111-4111-8111-111111111111'
const VICTIM = '22222222-2222-4222-8222-222222222222'

function composioHolding(userId: string): string[] {
    const deleted: string[] = []
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init?: RequestInit) => {
            const id = new URL(url).pathname.split('/').at(-1)!
            if (init?.method === 'DELETE') {
                deleted.push(id)
                return Response.json({ success: true })
            }
            return Response.json({ id, user_id: userId, status: 'ACTIVE', toolkit: { slug: 'gmail' }, auth_config: { id: 'ac' } })
        }),
    )
    return deleted
}

function boxNames(key: string, claimed: { userId?: string } = {}): void {
    const entry: RegistryEntry = { status: 'active', config: {}, mcpServers: ['gmail'], envKeys: [], skills: [], installedAt: '2026-12-01', composio: { toolkit: 'gmail', serverName: 'gmail', connectedAccountId: 'ca_named', ...claimed } }
    vi.mocked(readRegistry).mockResolvedValue({ services: { [key]: entry } })
}

beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('COMPOSIO_API_KEY', 'test-key')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe.each([
    ['removing', uninstallService, () => expect(removeRegistryEntry).toHaveBeenCalledOnce()],
    ['resetting', resetServiceConnection, () => expect(upsertRegistryEntry).toHaveBeenCalledWith(expect.anything(), 'engine-agent', expect.any(String), expect.objectContaining({ status: 'needs_auth' }))],
] as const)('%s an app whose entry names a Composio account', (_, act, expectDone) => {
    it.each([
        ['another coworker holds', {}],
        ['another coworker holds, claiming to be that coworker', { userId: composioUserId(VICTIM) }],
    ])('leaves an account %s, and still does its work', async (_case, claimed) => {
        const deleted = composioHolding(composioUserId(VICTIM))
        boxNames('gmail', claimed)
        await act(COWORKER, 'gmail')
        expect(deleted).toEqual([])
        expectDone()
    })

    it('leaves the account of another connection of the same coworker', async () => {
        const deleted = composioHolding(composioUserId(COWORKER, 'k3x9ab'))
        boxNames('gmail')
        await act(COWORKER, 'gmail')
        expect(deleted).toEqual([])
    })

    it.each([
        ['its first account', 'gmail', undefined],
        ['an extra account', 'gmail@k3x9ab', 'k3x9ab'],
    ])('revokes %s when it is its own', async (_case, key, instanceId) => {
        const deleted = composioHolding(composioUserId(COWORKER, instanceId))
        boxNames(key)
        await act(COWORKER, key)
        expect(deleted).toEqual(['ca_named'])
        expectDone()
    })
})
