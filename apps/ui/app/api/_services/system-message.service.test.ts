import { RERUN_BRAND } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, tableResolver } from '@/test/supabase-fake'

const mocks = vi.hoisted(() => ({ generateObject: vi.fn(), push: vi.fn(async () => true), branded: new Set<number>() }))

vi.mock('ai', () => ({ generateObject: mocks.generateObject }))
vi.mock('@/lib/ai/openrouter', () => ({ hasOpenRouterKey: () => true, openrouter: (model: string) => model }))
vi.mock('./push.service', () => ({ pushWorkspaceNotice: mocks.push }))
vi.mock('@/lib/brand/workspace', () => ({ workspaceBrand: async (id: number) => (mocks.branded.has(id) ? { ...RERUN_BRAND, organizationId: 'org-agency', name: 'Agency' } : RERUN_BRAND) }))

const { sendSystemMessage, systemMessageAudience, systemMessageKey } = await import('./system-message.service')

type Row = { id: string; workspace_id: number; message: string; recipients: Record<string, string>; metadata: { title: string; action: { label: string } | null } }

const CONTENT = { title: 'Google is suspending accounts', message: 'Switch to another connection.', action: { label: 'Open AI providers', destination: 'ai_providers', url: null } }
const KEY = systemMessageKey(CONTENT)
const WORKSPACES = [
    { id: 1, last_active_at: '2026-12-29T10:00:00Z', locale: 'en' },
    { id: 2, last_active_at: '2026-12-30T10:00:00Z', locale: 'en' },
    { id: 3, last_active_at: null, locale: 'en' },
]
const USERS = [{ id: 'alice', locale: 'en' }, { id: 'bruno', locale: 'fr' }, { id: 'chloe', locale: 'es' }]

// Keeps what is written, and leaves alone a row whose id it already has, as `on conflict do nothing`.
function database() {
    const notifications: Row[] = []
    const { client } = fakeSupabase((table, calls) => {
        const upsert = calls.find(call => call.method === 'upsert')
        if (!upsert) return tableResolver({ workspaces: WORKSPACES, users: USERS, notifications })(table, calls)
        const fresh = (upsert.args[0] as Row[]).filter(row => !notifications.some(kept => kept.id === row.id))
        notifications.push(...fresh)
        return { data: fresh.map(({ id }) => ({ id })) }
    })
    return { client, notifications }
}

const send = (client: ReturnType<typeof database>['client'], targets: { userId: string; workspaceId: number }[], options: { translate?: boolean; push?: boolean } = {}) => sendSystemMessage(client, { key: KEY, content: CONTENT, targets, translate: false, push: false, ...options })

const readerOf = (row: Row) => Object.keys(row.recipients)[0]

beforeEach(() => {
    vi.clearAllMocks()
    mocks.branded.clear()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mocks.generateObject.mockImplementation(async ({ system }: { system: string }) => {
        const language = system.includes('to French') ? 'fr' : 'es'
        return { object: { title: `titre ${language}`, message: `texte ${language}`, action: `bouton ${language}` } }
    })
})

describe('sendSystemMessage', () => {
    it('leaves one row for each person, which names them alone', async () => {
        const { client, notifications } = database()
        expect(await send(client, [{ userId: 'alice', workspaceId: 1 }, { userId: 'bruno', workspaceId: 1 }])).toMatchObject({ sent: 2, alreadyTold: 0 })
        expect(notifications.map(row => row.recipients)).toEqual([{ alice: 'workspace' }, { bruno: 'workspace' }])
    })

    it('never reaches the same person twice when it is sent again', async () => {
        const { client, notifications } = database()
        await send(client, [{ userId: 'alice', workspaceId: 1 }], { push: true })
        const again = await send(client, [{ userId: 'alice', workspaceId: 1 }, { userId: 'bruno', workspaceId: 1 }], { push: true })
        expect(again).toMatchObject({ sent: 1, alreadyTold: 1 })
        expect(notifications.map(readerOf)).toEqual(['alice', 'bruno'])
        expect(mocks.push.mock.calls.map(call => (call as unknown[])[1])).toEqual([
            expect.objectContaining({ userId: 'alice', kind: 'system' }),
            expect.objectContaining({ userId: 'bruno', kind: 'system' }),
        ])
    })

    it('counts the people whose phone rang', async () => {
        const { client } = database()
        mocks.push.mockResolvedValueOnce(false)
        expect(await send(client, [{ userId: 'alice', workspaceId: 1 }, { userId: 'bruno', workspaceId: 1 }], { push: true })).toMatchObject({ sent: 2, rung: 1 })
        expect(await send(client, [{ userId: 'chloe', workspaceId: 1 }])).toMatchObject({ sent: 1, rung: 0 })
    })

    it('writes once to someone in several workspaces, in the one active last', async () => {
        const { client, notifications } = database()
        await send(client, [{ userId: 'alice', workspaceId: 3 }, { userId: 'alice', workspaceId: 2 }, { userId: 'alice', workspaceId: 1 }])
        expect(notifications.map(row => row.workspace_id)).toEqual([2])
    })

    it('leaves out the workspaces of an organization, and counts who is only there', async () => {
        mocks.branded.add(2)
        const { client, notifications } = database()
        const result = await send(client, [{ userId: 'alice', workspaceId: 2 }, { userId: 'alice', workspaceId: 1 }, { userId: 'bruno', workspaceId: 2 }])
        expect(result).toMatchObject({ sent: 1, whiteLabel: 1 })
        expect(notifications.map(row => [readerOf(row), row.workspace_id])).toEqual([['alice', 1]])
    })

    it('writes to each person in their language, button included', async () => {
        const { client, notifications } = database()
        await send(client, [{ userId: 'alice', workspaceId: 1 }, { userId: 'bruno', workspaceId: 1 }], { translate: true })
        expect(mocks.generateObject).toHaveBeenCalledTimes(1)
        expect(notifications.map(row => [row.metadata.title, row.message, row.metadata.action?.label])).toEqual([
            [CONTENT.title, CONTENT.message, CONTENT.action.label],
            ['titre fr', 'texte fr', 'bouton fr'],
        ])
    })

    it('sends the English to those whose language failed, and names it', async () => {
        mocks.generateObject.mockRejectedValue(new Error('model down'))
        const { client, notifications } = database()
        expect(await send(client, [{ userId: 'chloe', workspaceId: 1 }], { translate: true })).toMatchObject({ sent: 1, untranslated: ['es'] })
        expect(notifications[0].message).toBe(CONTENT.message)
    })

    it('refuses a button that opens nothing', async () => {
        const { client, notifications } = database()
        const content = { ...CONTENT, action: { label: 'Read', destination: 'link', url: 'javascript:alert(1)' } }
        await expect(sendSystemMessage(client, { key: 'k', content, targets: [{ userId: 'alice', workspaceId: 1 }], translate: false, push: false })).rejects.toThrow()
        expect(notifications).toEqual([])
    })
})

describe('systemMessageAudience', () => {
    it('counts before sending what the send then does', async () => {
        const { client } = database()
        await send(client, [{ userId: 'alice', workspaceId: 1 }])
        mocks.branded.add(3)
        const audience = await systemMessageAudience(client, KEY, [{ userId: 'alice', workspaceId: 1 }, { userId: 'bruno', workspaceId: 1 }, { userId: 'chloe', workspaceId: 3 }])
        expect(audience).toEqual({ recipients: [{ userId: 'bruno', workspaceId: 1 }], alreadyTold: 1, whiteLabel: 1 })
    })
})
