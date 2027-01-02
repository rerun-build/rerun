import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { withServiceRole } from '@/test/service-role'
import { fakeTables, type FakeSupabase } from '@/test/supabase-fake'

vi.mock('@/supabase/serviceRole', () => import('@/test/service-role'))
vi.mock('@/lib/engine/client', () => ({ supportsRemoteComputers: vi.fn(async () => true), getEngineHealth: vi.fn() }))
vi.mock('@/lib/engine/remote-client', () => ({ syncRemoteAdmin: vi.fn(), deleteRemoteComputer: vi.fn(async () => undefined) }))
vi.mock('@rerun/cloud/engines', () => ({ DESKTOP_DIRECT: false, desktopRelayBase: vi.fn() }))

const { syncRemoteAdmin } = await import('@/lib/engine/remote-client')
const { computerAdminOf, setComputerAdmin, syncComputerAdmin } = await import('./remote-computer-admin.service')

const TOKEN = 'rrn_computer_owner'
const TONIGHT = new Date(Date.now() + 6 * 3_600_000).toISOString()
const PAST = new Date(Date.now() - 1_000).toISOString()
const OFF = { ready: true, on: false, until: null, applied: 0 }

const as = (userId: string) => ({ workspace: { id: 7 }, userId }) as never
const OWNER = as('owner')

type Row = Record<string, unknown>
let db: FakeSupabase
let tables: Record<string, Row[]>

const row = () => tables.remote_computers[0]

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(syncRemoteAdmin).mockResolvedValue(undefined)
    tables = {
        remote_computers: [
            {
                id: 'c1',
                workspace_id: 7,
                name: 'Studio',
                handle: 'studio',
                linked_by: 'owner',
                revoked_at: null,
                token_hash: createHash('sha256').update(TOKEN).digest('hex'),
                admin_ready: true,
                admin_on: false,
                admin_until: null,
                admin_change: 0,
                admin_applied: 0,
                admin_changed_at: null,
            },
        ],
        workspace_members: [
            { workspace_id: 7, user_id: 'owner', role: 'member' },
            { workspace_id: 7, user_id: 'boss', role: 'admin' },
        ],
        engine_pool: [{ claimed_by_workspace_id: 7, engine_host: 'http://10.0.0.9:3000', engine_api_key: 'key', host_id: 'h', box_index: 1 }],
    }
    db = withServiceRole(fakeTables(tables))
})

describe('an order given from another device', () => {
    it('is numbered, then the computer is told to read it', async () => {
        await setComputerAdmin(OWNER, 'c1', { on: true, until: TONIGHT })
        expect(row()).toMatchObject({ admin_on: true, admin_until: TONIGHT, admin_change: 1, admin_applied: 0 })
        expect(syncRemoteAdmin).toHaveBeenCalledWith({ baseUrl: 'http://10.0.0.9:3000', apiKey: 'key' }, 'c1')
    })

    it('is refused to anyone but the person who linked the computer, an admin of the workspace included', async () => {
        for (const change of [{ on: true, until: TONIGHT }, { on: false, until: null }]) await expect(setComputerAdmin(as('boss'), 'c1', change)).rejects.toMatchObject({ code: 'computerAdminOwnerOnly' })
        expect(db.writes('remote_computers')).toEqual([])
        expect(syncRemoteAdmin).not.toHaveBeenCalled()
    })

    it('is refused for a computer of another workspace, or one unlinked', async () => {
        await expect(setComputerAdmin({ workspace: { id: 8 }, userId: 'owner' } as never, 'c1', { on: true, until: null })).rejects.toMatchObject({ code: 'computerNotFound' })
        row().revoked_at = PAST
        await expect(setComputerAdmin(OWNER, 'c1', { on: true, until: null })).rejects.toMatchObject({ code: 'computerNotFound' })
    })

    it('turns on only a computer that is ready, and off in any case', async () => {
        row().admin_ready = false
        await expect(setComputerAdmin(OWNER, 'c1', { on: true, until: null })).rejects.toMatchObject({ code: 'computerAdminNotReady' })
        await setComputerAdmin(OWNER, 'c1', { on: false, until: null })
        expect(row()).toMatchObject({ admin_on: false, admin_change: 1 })
        row().admin_ready = null
        await expect(setComputerAdmin(OWNER, 'c1', { on: false, until: null })).rejects.toMatchObject({ code: 'computerAdminNotReady' })
    })

    it('never turns on for an instant already past', async () => {
        await expect(setComputerAdmin(OWNER, 'c1', { on: true, until: PAST })).rejects.toMatchObject({ code: 'generic' })
        expect(db.writes('remote_computers')).toEqual([])
    })

    it('stands when the computer cannot be told yet', async () => {
        vi.spyOn(console, 'warn').mockImplementation(() => {})
        vi.mocked(syncRemoteAdmin).mockRejectedValue(new Error('offline'))
        await setComputerAdmin(OWNER, 'c1', { on: true, until: null })
        expect(row()).toMatchObject({ admin_on: true, admin_change: 1 })
    })
})

describe('what the computer reports', () => {
    it('reads the order it has not dealt with, then reports what it did of it', async () => {
        await setComputerAdmin(OWNER, 'c1', { on: true, until: TONIGHT })
        const { order } = await syncComputerAdmin(TOKEN, OFF)
        expect(order).toMatchObject({ change: 1, on: true, until: TONIGHT })
        expect(order?.ageMs).toBeLessThan(5_000)
        expect(row()).toMatchObject({ admin_on: true, admin_applied: 0 })
        expect(await syncComputerAdmin(TOKEN, { ready: true, on: true, until: TONIGHT, applied: 1 })).toEqual({ order: null })
        expect(row()).toMatchObject({ admin_on: true, admin_applied: 1 })
    })

    it('shows an order the computer refused as off', async () => {
        await setComputerAdmin(OWNER, 'c1', { on: true, until: TONIGHT })
        await syncComputerAdmin(TOKEN, { ...OFF, applied: 1 })
        expect(computerAdminOf(row() as never, 'owner', 'Léa')).toMatchObject({ on: false, pending: false })
    })

    it('loses to an order that came in while it was on its way', async () => {
        const update = db.client.from.bind(db.client)
        let crossed = false
        vi.spyOn(db.client, 'from').mockImplementation(((table: never) => {
            const chain = update(table) as unknown as { update: (payload: Row) => unknown }
            if (table !== ('remote_computers' as never)) return chain
            return new Proxy(chain, {
                get(target, prop) {
                    if (prop === 'update' && !crossed) {
                        crossed = true
                        tables.remote_computers[0] = { ...row(), admin_on: true, admin_until: TONIGHT, admin_change: 1, admin_changed_at: new Date().toISOString() }
                    }
                    return target[prop as 'update']
                },
            })
        }) as never)
        const { order } = await syncComputerAdmin(TOKEN, { ...OFF, ready: false })
        expect(order).toMatchObject({ change: 1, on: true })
        expect(row()).toMatchObject({ admin_on: true, admin_change: 1, admin_applied: 0, admin_ready: false })
    })

    it('writes nothing when nothing changed', async () => {
        await syncComputerAdmin(TOKEN, OFF)
        expect(db.writes('remote_computers')).toEqual([])
    })

    it('is refused to a token nobody holds, a revoked one, and one whose person left', async () => {
        await expect(syncComputerAdmin('rrn_computer_other', OFF)).rejects.toMatchObject({ reason: 'invalid', status: 401 })
        row().revoked_at = PAST
        await expect(syncComputerAdmin(TOKEN, OFF)).rejects.toMatchObject({ reason: 'revoked', status: 401 })
        row().revoked_at = null
        tables.workspace_members = []
        await expect(syncComputerAdmin(TOKEN, OFF)).rejects.toMatchObject({ reason: 'revoked', status: 401 })
        expect(row().revoked_at).not.toBeNull()
    })
})

describe('what a screen shows', () => {
    it('is off once its end has passed, whatever the computer last said', () => {
        Object.assign(row(), { admin_on: true, admin_until: PAST })
        expect(computerAdminOf(row() as never, 'owner', 'Léa')).toEqual({ on: false, until: null, mine: true, ready: true, pending: false, ownerName: 'Léa' })
    })

    it('says whose it is, and nothing for a computer that cannot be steered from elsewhere', () => {
        expect(computerAdminOf(row() as never, 'boss', 'Léa')).toMatchObject({ mine: false, ownerName: 'Léa' })
        row().admin_ready = null
        expect(computerAdminOf(row() as never, 'owner', 'Léa')).toBeUndefined()
    })
})
