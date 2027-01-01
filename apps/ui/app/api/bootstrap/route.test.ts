import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ identity: vi.fn(), disk: vi.fn(), threads: vi.fn(), changelog: vi.fn(), conversations: vi.fn(), brainPage: vi.fn(), vault: vi.fn() }))
vi.mock('@/supabase/session/getServerSession', () => ({ getSessionIdentity: mocks.identity }))
vi.mock('@/app/api/_actions/machine.actions', () => ({ getMachineDiskAlertAction: mocks.disk }))
vi.mock('@/app/api/_actions/session.actions', () => ({ listAgentThreadsAction: mocks.threads }))
vi.mock('@/app/api/_actions/changelog.actions', () => ({ listChangelogAction: mocks.changelog }))
vi.mock('@/app/api/_actions/foreman-conversation.actions', () => ({ listForemanConversationsAction: mocks.conversations }))
vi.mock('@/app/api/_actions/brain.actions', () => ({ readBrainPageAction: mocks.brainPage }))
vi.mock('@/app/api/_actions/vault.actions', () => ({ listVaultAction: mocks.vault }))

import { AppError } from '@/lib/i18n/action-error'
import { GET } from './route'

const ask = (parts: string) => GET(new Request(`http://hub.test/api/bootstrap?parts=${parts}`))

async function lines(response: Response) {
    return (await response.text())
        .split('\n')
        .filter(Boolean)
        .map(line => JSON.parse(line))
}

describe('GET /api/bootstrap', () => {
    beforeEach(() => {
        for (const mock of Object.values(mocks)) mock.mockReset()
        mocks.identity.mockResolvedValue({ id: 'user-1' })
    })

    it('streams one line per part, never cached', async () => {
        mocks.disk.mockResolvedValue({ level: 'warn' })
        mocks.threads.mockResolvedValue(null)
        const response = await ask('machineDisk,agentThreads:foreman')
        expect(response.headers.get('cache-control')).toBe('private, no-store')
        expect(response.headers.get('content-type')).toContain('application/x-ndjson')
        expect(await lines(response)).toEqual(expect.arrayContaining([{ key: 'machineDisk', data: { level: 'warn' } }, { key: 'agentThreads:foreman', data: null }]))
        expect(mocks.threads).toHaveBeenCalledWith('foreman')
    })

    it('reads a part whose id is optional with or without one', async () => {
        mocks.conversations.mockResolvedValue([])
        expect(await lines(await ask('foremanConversations'))).toEqual([{ key: 'foremanConversations', data: [] }])
        expect(await lines(await ask('foremanConversations:thread-1'))).toEqual([{ key: 'foremanConversations:thread-1', data: [] }])
        expect(mocks.conversations.mock.calls).toEqual([[undefined, undefined], [undefined, 'thread-1']])
    })

    it('hands back the code of a refusal and keeps the other parts', async () => {
        mocks.changelog.mockRejectedValue(new AppError('notMember'))
        mocks.disk.mockResolvedValue(null)
        expect(await lines(await ask('changelog,machineDisk'))).toEqual(expect.arrayContaining([{ key: 'changelog', error: 'notMember' }, { key: 'machineDisk', data: null }]))
    })

    it('reads a page of the Brain by its slug, beside a Vault the caller may not open', async () => {
        mocks.brainPage.mockResolvedValue({ page: { slug: 'acme-corp' } })
        mocks.vault.mockRejectedValue(new AppError('featureUnavailable'))
        expect(await lines(await ask('vaultListing,brainPage:acme-corp'))).toEqual(expect.arrayContaining([{ key: 'vaultListing', error: 'featureUnavailable' }, { key: 'brainPage:acme-corp', data: { page: { slug: 'acme-corp' } } }]))
        expect(mocks.brainPage).toHaveBeenCalledWith('acme-corp')
    })

    it('says nothing of an unexpected failure but that it failed', async () => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        mocks.disk.mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.4:5432'))
        expect(await lines(await ask('machineDisk'))).toEqual([{ key: 'machineDisk', error: 'generic' }])
    })

    it('refuses a caller without a session before reading anything', async () => {
        mocks.identity.mockResolvedValue(null)
        const response = await ask('machineDisk')
        expect(response.status).toBe(401)
        expect(mocks.disk).not.toHaveBeenCalled()
    })

    it.each(['', 'nothing', 'machineDisk:user-2', 'agentThreads', 'agentThreads:../x', 'agentThreads:a:b', 'agentDetail', 'sessionActiveRun', 'vaultListing:7', 'brainPage:../x', 'machineDisk,nothing'])('refuses the parts %j', async parts => {
        const response = await ask(parts)
        expect(response.status).toBe(400)
        expect(mocks.identity).not.toHaveBeenCalled()
    })
})
