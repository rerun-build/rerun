import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    emitWebhookEvent: vi.fn(),
    coworkerRowIdsOf: vi.fn(),
}))

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMany: vi.fn(), selectMaybeSingle: async () => ({ data: { id: 'row-bob', workspace_id: 1, kind: 'agent' } }) }))
vi.mock('@/app/api/_auth/access', () => ({ coworkerRowIdsOf: mocks.coworkerRowIdsOf, workspaceActor: (workspaceId: number) => ({ kind: 'workspace', workspaceId }) }))
vi.mock('./emit', () => ({ emitWebhookEvent: mocks.emitWebhookEvent, lastStateEvent: vi.fn(), stateDedupKey: vi.fn(), workspaceHasWebhooks: async () => true }))
vi.mock('./payload', async importOriginal => ({ ...(await importOriginal<typeof import('./payload')>()), webhookOrigin: async () => 'https://app.test' }))

const { emitEngineWebhook } = await import('./hub-events')

const started = (starter: Record<string, unknown>) => ({ event: 'agent.run.started' as const, agentId: 'engine-bob', sessionId: 'session-b', runId: 'run-b', message: String(starter.kind), source: 'chat', metadata: { starter } })
const sentStarter = () => (mocks.emitWebhookEvent.mock.calls[0][1] as { data: { run: { starter: unknown } } }).data.run.starter

beforeEach(() => {
    mocks.emitWebhookEvent.mockReset()
    mocks.coworkerRowIdsOf.mockReset()
})

describe('run.started', () => {
    it('names the coworker that started the run by its id in the app', async () => {
        mocks.coworkerRowIdsOf.mockResolvedValue(new Map([['engine-alice', 'row-alice']]))
        await emitEngineWebhook(1, started({ kind: 'coworker', id: 'engine-alice' }))
        expect(mocks.coworkerRowIdsOf).toHaveBeenCalledWith({ kind: 'workspace', workspaceId: 1 }, ['engine-alice'])
        expect(sentStarter()).toEqual({ kind: 'coworker', id: 'row-alice' })
    })

    it('says null for a coworker deleted since', async () => {
        mocks.coworkerRowIdsOf.mockResolvedValue(new Map())
        await emitEngineWebhook(1, started({ kind: 'coworker', id: 'engine-gone' }))
        expect(sentStarter()).toEqual({ kind: 'coworker', id: null })
    })

    it('hands any other starter on as the engine sent it, without a read', async () => {
        await emitEngineWebhook(1, started({ kind: 'person', id: 'user-1' }))
        expect(mocks.coworkerRowIdsOf).not.toHaveBeenCalled()
        expect(sentStarter()).toEqual({ kind: 'person', id: 'user-1' })
    })
})
