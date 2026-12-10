import { mobileApi, type NotificationPrefsPatch } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import { CONTRACT_WORKSPACE, callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

// The notification settings of the mobile app, read and changed in the workspace the app has open.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null, tables: {} as Record<string, Record<string, unknown>[]> }))

vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))

const ACCOUNT_PREFS = { version: 2, scope: 'mine', toast: true, sound: false, email: true, coworkers: { 'agent-ledger': { mode: 'muted' } }, tasks: {}, categories: { billing: true, product: false } }
const OTHER_WORKSPACE = 9

// The fake answers each read from the tables as they are, so every write is kept in them.
function keepWrites() {
    for (const table of ['users', 'workspace_members']) {
        for (const write of state.db!.writes(table)) {
            const row = state.tables[table].find(candidate => write.filters.every(call => call.method !== 'eq' || candidate[call.args[0] as string] === call.args[1]))
            if (row) Object.assign(row, write.payload)
        }
    }
}

function inWorkspace(workspaceId: number) {
    state.ctx = contractContext(state.db!, { workspace: { ...CONTRACT_WORKSPACE, id: workspaceId } })
    return { headers: { 'x-workspace-id': String(workspaceId) } }
}

async function read(workspaceId: number) {
    const { GET } = await import('@/app/api/v1/me/notifications/route')
    return expectContract(mobileApi.getNotificationPrefs, await callRoute(GET, mobileApi.getNotificationPrefs, inWorkspace(workspaceId)))
}

async function change(workspaceId: number, body: NotificationPrefsPatch) {
    const { PATCH } = await import('@/app/api/v1/me/notifications/route')
    const prefs = await expectContract(mobileApi.updateNotificationPrefs, await callRoute(PATCH, mobileApi.updateNotificationPrefs, { body, ...inWorkspace(workspaceId) }))
    keepWrites()
    return prefs
}

describe('the notification settings of the mobile app', () => {
    beforeEach(() => {
        state.tables = {
            users: [{ id: 'user-ada', email_notification_prefs: structuredClone(ACCOUNT_PREFS) }],
            workspace_members: [
                { workspace_id: CONTRACT_WORKSPACE.id, user_id: 'user-ada', notification_prefs: null },
                { workspace_id: OTHER_WORKSPACE, user_id: 'user-ada', notification_prefs: null },
            ],
        }
        state.db = fakeSupabase((table, calls) => tableResolver(state.tables)(table, calls))
        state.ctx = contractContext(state.db)
    })

    it('reads the settings of the account in a workspace never set apart', async () => {
        expect(await read(CONTRACT_WORKSPACE.id)).toMatchObject({ scope: 'mine', sound: false, coworkers: { 'agent-ledger': { mode: 'muted' } }, categories: { billing: true, product: false } })
    })

    it('merges a change into the settings of the workspace and answers the whole settings', async () => {
        const prefs = await change(CONTRACT_WORKSPACE.id, { scope: 'needed', coworkers: { 'agent-scout': { mode: 'everything' } } })
        expect(prefs).toMatchObject({ scope: 'needed', sound: false, coworkers: { 'agent-ledger': { mode: 'muted' }, 'agent-scout': { mode: 'everything' } } })
        const [write] = state.db!.writes('workspace_members')
        expect(write.payload).toEqual({ notification_prefs: prefs })
        expect(write.filters.map(call => call.args)).toEqual([
            ['user_id', 'user-ada'],
            ['workspace_id', CONTRACT_WORKSPACE.id],
        ])
        expect(state.db!.writes('users')).toEqual([])
    })

    // RER-939: the scope chosen in one workspace was the account's, so the next workspace overwrote it.
    it('keeps the scope chosen in one workspace when another one picks a different one', async () => {
        await change(CONTRACT_WORKSPACE.id, { scope: 'nothing', email: false })
        await change(OTHER_WORKSPACE, { scope: 'everything' })
        expect(await read(CONTRACT_WORKSPACE.id)).toMatchObject({ scope: 'nothing', email: false })
        expect(await read(OTHER_WORKSPACE)).toMatchObject({ scope: 'everything', email: true })
        expect(state.db!.writes('users')).toEqual([])
    })

    it('keeps the account emails on the account, the same in every workspace', async () => {
        await change(OTHER_WORKSPACE, { categories: { product: true } })
        expect(state.db!.writes('workspace_members')).toEqual([])
        expect(await read(CONTRACT_WORKSPACE.id)).toMatchObject({ categories: { billing: true, product: true } })
    })
})
