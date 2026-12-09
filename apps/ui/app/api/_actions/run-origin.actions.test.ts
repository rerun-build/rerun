import { beforeEach, describe, expect, it, vi } from 'vitest'

import { EngineRequestError, EngineUnreachableError } from '@/lib/engine/client/errors'

const mocks = vi.hoisted(() => ({ resolveAgentTarget: vi.fn(), requireFeatureContext: vi.fn(), getTrigger: vi.fn(), getSchedule: vi.fn() }))

vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: mocks.resolveAgentTarget }))
vi.mock('@/lib/workspace/features.server', () => ({ requireFeatureContext: mocks.requireFeatureContext }))
vi.mock('@/lib/engine/client', async () => ({ ...(await vi.importActual<typeof import('@/lib/engine/client/errors')>('@/lib/engine/client/errors')), getTrigger: mocks.getTrigger, getSchedule: mocks.getSchedule }))

const { readScheduleAction, readTriggerAction } = await import('./run-origin.actions')

const conn = { baseUrl: 'https://engine.test', apiKey: 'key' }
const notFound = (error: string) => new EngineRequestError('rerun-engine GET failed: 404', 404, { method: 'GET', path: '/x', body: { error } })

beforeEach(() => {
    vi.clearAllMocks()
    mocks.requireFeatureContext.mockResolvedValue({})
    mocks.resolveAgentTarget.mockResolvedValue({ conn, engineAgentId: 'engine-1' })
})

describe('reading what started a run', () => {
    it('returns the webhook as the engine has it', async () => {
        mocks.getTrigger.mockResolvedValue({ slug: 'stripe', name: 'Stripe' })
        await expect(readTriggerAction('agent-1', 'stripe')).resolves.toEqual({ status: 'found', item: { slug: 'stripe', name: 'Stripe' } })
        expect(mocks.getTrigger).toHaveBeenCalledWith(conn, 'engine-1', 'stripe')
        expect(mocks.requireFeatureContext).toHaveBeenCalledWith('routines')
    })

    it("calls it deleted only on the engine's own not found", async () => {
        mocks.getTrigger.mockRejectedValue(notFound('trigger not found'))
        await expect(readTriggerAction('agent-1', 'stripe')).resolves.toEqual({ status: 'deleted' })
        mocks.getSchedule.mockRejectedValue(notFound('schedule not found'))
        await expect(readScheduleAction('agent-1', 'digest')).resolves.toEqual({ status: 'deleted' })
    })

    it('calls anything else unavailable: another 404, a machine that does not answer, a refusal', async () => {
        mocks.getTrigger.mockRejectedValueOnce(notFound('agent not found'))
        await expect(readTriggerAction('agent-1', 'stripe')).resolves.toEqual({ status: 'unavailable' })
        mocks.getTrigger.mockRejectedValueOnce(new EngineUnreachableError(new Error('ECONNREFUSED')))
        await expect(readTriggerAction('agent-1', 'stripe')).resolves.toEqual({ status: 'unavailable' })
        mocks.getSchedule.mockRejectedValueOnce(new EngineRequestError('rerun-engine GET failed: 500', 500))
        await expect(readScheduleAction('agent-1', 'digest')).resolves.toEqual({ status: 'unavailable' })
        mocks.getSchedule.mockRejectedValueOnce(notFound('trigger not found'))
        await expect(readScheduleAction('agent-1', 'digest')).resolves.toEqual({ status: 'unavailable' })
        mocks.requireFeatureContext.mockRejectedValueOnce(new Error('routines off'))
        await expect(readScheduleAction('agent-1', 'digest')).resolves.toEqual({ status: 'unavailable' })
    })
})
