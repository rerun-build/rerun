import { beforeEach, describe, expect, it, vi } from 'vitest'

import { fakeSupabase, tableResolver, writeMethodOf, type FakeSupabase } from '@/test/supabase-fake'
import type { HeldSignal } from './held-signals.service'

let db: FakeSupabase

vi.mock('@rerun/cloud/engines', () => ({ requestWorkspaceWake: vi.fn() }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => db.client }))
vi.mock('./workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn(async () => ({ baseUrl: 'http://engine', apiKey: 'k' })) }))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), fireTrigger: vi.fn() }))
vi.mock('@/lib/triggers/received', () => ({ emitTriggerReceived: vi.fn() }))
vi.mock('./slack-inbound.service', () => ({ handleSlackEvent: vi.fn() }))
vi.mock('./telegram-inbound.service', () => ({ handleTelegramUpdate: vi.fn() }))

const { EngineUnreachableError, fireTrigger } = await import('@/lib/engine/client')
const { emitTriggerReceived } = await import('@/lib/triggers/received')
const { handleSlackEvent } = await import('./slack-inbound.service')
const { handleTelegramUpdate } = await import('./telegram-inbound.service')
const { heldSignalSealer } = await import('./held-signals.service')
const { deliverHeldSignals } = await import('./held-signals-delivery.service')

const call = { token: 'secret', method: 'POST' as const, query: '', contentType: 'application/json', body: '{}', bodyBytes: 2 }
const trigger = (slug = 'new-lead'): HeldSignal => ({ kind: 'trigger', engineAgentId: 'nora', slug, call })
const row = (id: string, signal: HeldSignal, over: object = {}) => ({ id, workspace_id: 7, sealed: heldSignalSealer.seal(JSON.stringify(signal)), attempts: 0, claimed_at: null, created_at: new Date(Date.now() - 60_000).toISOString(), ...over })

function world(held: object[], { asleep = false, claimed = true } = {}) {
    const tables = tableResolver({ workspaces: [{ id: 7, asleep_at: asleep ? '2026-12-01T00:00:00Z' : null }], workspace_held_signals: held, app_connections: [{ id: 'c1', workspace_id: 7, label: 'Nora' }] })
    db = fakeSupabase((table, calls) => (writeMethodOf(calls) === 'update' ? { data: claimed ? [{ id: 'x' }] : [] } : tables(table, calls)))
}
const deleted = () => db.writes('workspace_held_signals').filter(write => write.method === 'delete').map(write => write.filters.find(filter => filter.method === 'eq')?.args[1])

beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('HELD_SIGNALS_KEY', 'held-signals-test-key')
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(fireTrigger).mockResolvedValue({ fired: true, status: 202, runId: 'run-1' })
})

describe('deliverHeldSignals', () => {
    it('delivers in the order they came, then forgets them', async () => {
        world([row('b', trigger('second')), row('a', trigger('first'), { created_at: new Date(Date.now() - 120_000).toISOString() })])
        await deliverHeldSignals(7)
        expect(vi.mocked(fireTrigger).mock.calls.map(args => args[2])).toEqual(['first', 'second'])
        expect(vi.mocked(fireTrigger).mock.calls[0][3]).toEqual(call)
        expect(emitTriggerReceived).toHaveBeenCalledTimes(2)
        expect(deleted()).toEqual(['a', 'b'])
    })

    it('hands a kept message to the app it came from', async () => {
        const envelope = { event_id: 'Ev1' } as never
        const update = { update_id: 1 }
        world([row('a', { kind: 'slack', connectionId: 'c1', envelope }), row('b', { kind: 'telegram', connectionId: 'c1', update, album: [] })])
        await deliverHeldSignals(7)
        expect(handleSlackEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 'c1' }), envelope)
        expect(handleTelegramUpdate).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ id: 'c1' }), update, { album: [] })
        expect(deleted()).toEqual(['a', 'b'])
    })

    it('forgets a call the engine refused, and keeps one it could not take', async () => {
        world([row('refused', trigger()), row('down', trigger()), row('unreachable', trigger())])
        vi.mocked(fireTrigger).mockResolvedValueOnce({ fired: false, status: 401 }).mockResolvedValueOnce({ fired: false, status: 503 }).mockRejectedValueOnce(new Error('ECONNREFUSED'))
        await deliverHeldSignals(7)
        expect(deleted()).toEqual(['refused'])
    })

    it('never sends twice a call the machine took without answering', async () => {
        world([row('slow', trigger()), row('refused-connection', trigger())])
        vi.mocked(fireTrigger).mockRejectedValueOnce(new EngineUnreachableError(new DOMException('timed out', 'TimeoutError'))).mockRejectedValueOnce(new EngineUnreachableError(new TypeError('fetch failed')))
        await deliverHeldSignals(7)
        expect(deleted()).toEqual(['slow'])
    })

    it('gives up after five tries or a week', async () => {
        world([row('tried', trigger(), { attempts: 5 }), row('old', trigger(), { created_at: new Date(Date.now() - 8 * 86_400_000).toISOString() })])
        await deliverHeldSignals(7)
        expect(fireTrigger).not.toHaveBeenCalled()
        expect(deleted()).toEqual(['old', 'tried'])
    })

    it('leaves a signal another hub is delivering', async () => {
        world([row('a', trigger())], { claimed: false })
        await deliverHeldSignals(7)
        expect(fireTrigger).not.toHaveBeenCalled()
        expect(deleted()).toEqual([])
    })

    it('does nothing while the workspace still sleeps', async () => {
        world([row('a', trigger())], { asleep: true })
        await deliverHeldSignals(7)
        expect(fireTrigger).not.toHaveBeenCalled()
        expect(db.writes('workspace_held_signals')).toEqual([])
    })
})
