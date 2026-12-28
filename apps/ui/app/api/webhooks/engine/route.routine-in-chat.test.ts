import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
    afterTasks: [] as Promise<unknown>[],
    markRunInConversation: vi.fn<(workspaceId: number, agentId: string, sessionId: string, carriesOn: boolean) => Promise<boolean>>(async () => true),
    liftLimitPause: vi.fn(async () => {}),
    emitScheduleFiredInConversation: vi.fn(async () => {}),
    emitEngineWebhook: vi.fn(async () => {}),
}))

vi.mock('next/server', () => ({ after: (task: () => Promise<unknown>) => void mocks.afterTasks.push(task()) }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ authenticateEngineToken: async () => ({ workspaceId: 7 }) }))
vi.mock('@/app/api/_services/notification.service', () => ({ liftLimitPause: mocks.liftLimitPause, markRunInConversation: mocks.markRunInConversation, recordNotification: vi.fn() }))
vi.mock('@/app/api/_services/ai-account-alert.service', () => ({ closeReconnectedAccounts: vi.fn(), releaseSignedOutSessions: vi.fn() }))
vi.mock('@/app/api/_services/getting-started.service', () => ({ recordGettingStartedEvent: vi.fn() }))
vi.mock('@/app/api/_services/notification-audience.service', () => ({ followAuthorOfCreatedTask: vi.fn() }))
vi.mock('@/app/api/_services/vault-alert.service', () => ({ alertLostVaultEntry: vi.fn() }))
vi.mock('@/lib/webhooks/hub-events', () => ({ aiAccountStateKey: vi.fn(), emitConnectionEvent: vi.fn(), emitEngineWebhook: mocks.emitEngineWebhook, emitScheduleFiredInConversation: mocks.emitScheduleFiredInConversation }))

const { POST } = await import('./route')

const started = { event: 'agent.run.started', kind: 'info', agentId: 'engine-own', sessionId: 'engine-chat', runId: 'run-3', message: 'schedule', source: 'schedule', metadata: { scheduleSlug: 'retest', scheduleName: 'Retest' }, timestamp: '2026-12-15T10:00:00.000Z' }
const post = (body: object) => POST(new Request('https://rerun.test/api/webhooks/engine', { method: 'POST', headers: { authorization: 'Bearer box-key', 'content-type': 'application/json' }, body: JSON.stringify(body) }))
const afterResponse = () => Promise.all(mocks.afterTasks.splice(0))

beforeEach(() => {
    vi.clearAllMocks()
    mocks.markRunInConversation.mockResolvedValue(true)
})

// RER-1186: a routine created in a chat runs in that chat, which no session creation announces.
describe('the start of a routine run in the chat it was created from', () => {
    it('marks the chat working and tells the webhooks the routine fired', async () => {
        expect((await post(started)).status).toBe(202)
        await afterResponse()

        expect(mocks.markRunInConversation).toHaveBeenCalledWith(7, 'engine-own', 'engine-chat', false)
        expect(mocks.emitScheduleFiredInConversation).toHaveBeenCalledWith(7, expect.objectContaining({ runId: 'run-3', sessionId: 'engine-chat' }))
        expect(mocks.emitEngineWebhook).toHaveBeenCalledOnce()
    })

    it('says so when the engine carries on a conversation, the thread of a routine included (RER-1368)', async () => {
        await post({ ...started, metadata: { ...started.metadata, inConversation: true } })
        await afterResponse()

        expect(mocks.markRunInConversation).toHaveBeenCalledWith(7, 'engine-own', 'engine-chat', true)
        expect(mocks.emitScheduleFiredInConversation).toHaveBeenCalledOnce()
    })

    it("tells nothing more for a run in the routine's own thread, announced when it opened", async () => {
        mocks.markRunInConversation.mockResolvedValue(false)
        await post(started)
        await afterResponse()

        expect(mocks.emitScheduleFiredInConversation).not.toHaveBeenCalled()
    })

    it('tells nothing more when the run carries on after its plan came back', async () => {
        await post({ ...started, runId: 'run-4', metadata: { starter: { kind: 'schedule' } } })
        await afterResponse()

        expect(mocks.markRunInConversation).not.toHaveBeenCalled()
        expect(mocks.emitScheduleFiredInConversation).not.toHaveBeenCalled()
        expect(mocks.emitEngineWebhook).toHaveBeenCalledOnce()
    })

    it('leaves the start of a chat run alone', async () => {
        await post({ ...started, source: 'chat' })
        await afterResponse()

        expect(mocks.markRunInConversation).not.toHaveBeenCalled()
        expect(mocks.emitScheduleFiredInConversation).not.toHaveBeenCalled()
    })
})

// RER-1645: a call that carries on the thread a conversation already has with a coworker opens nothing.
describe('the start of a run another coworker called', () => {
    it('marks its thread working, whatever thread it carries on', async () => {
        await post({ ...started, source: 'chat', metadata: { starter: { kind: 'coworker', id: 'engine-nora' } } })
        await afterResponse()

        expect(mocks.markRunInConversation).toHaveBeenCalledWith(7, 'engine-own', 'engine-chat', true)
        expect(mocks.emitScheduleFiredInConversation).not.toHaveBeenCalled()
    })
})
