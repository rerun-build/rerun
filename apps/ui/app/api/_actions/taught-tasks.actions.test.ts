import { beforeEach, describe, expect, it, vi } from 'vitest'

import { cardPlaceIn, conversationOfRun, resolveTaughtTasks } from '@/app/api/_services/taught-tasks.service'
import * as engine from '@/lib/engine/client'
import { listTaughtTasksAction, readTaughtTaskAction, runTaughtTaskAction, saveTaughtTaskAction, startTeachingAction } from './taught-tasks.actions'

vi.mock('next-intl/server', () => ({ getTranslations: async () => (key: string, values?: Record<string, string>) => (values ? `${key}:${values.name}` : key) }))
vi.mock('@/app/api/_services/taught-tasks.service', () => ({ cardPlaceIn: vi.fn(), conversationOfRun: vi.fn(), resolveTaughtTasks: vi.fn() }))
vi.mock('@/app/api/_services/workspace-engine.service', () => import('@/app/api/_services/no-engine-error'))
vi.mock('@/lib/engine/client', async importOriginal => ({
    EngineRequestError: (await importOriginal<typeof import('@/lib/engine/client')>()).EngineRequestError,
    listTaughtTasks: vi.fn(),
    readTaughtTask: vi.fn(),
    requireEngineCapabilities: vi.fn(),
    runTaughtTask: vi.fn(),
    saveTaughtTask: vi.fn(),
    startTeaching: vi.fn(),
    supportsTaughtTasks: vi.fn(),
}))

const conn = { baseUrl: 'https://engine.test', apiKey: 'box-key' }
const target = { conn, agentId: 'agent', engineAgentId: 'engine-agent' }
const card = { sessionId: 'engine-session', message: 'showTask' }
const refused = (status: number) => new engine.EngineRequestError('refused', status)

beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(resolveTaughtTasks).mockResolvedValue(target as never)
    vi.mocked(engine.supportsTaughtTasks).mockResolvedValue(true)
    vi.mocked(cardPlaceIn).mockResolvedValue(card)
})

describe('taught tasks', () => {
    it('are null on a machine that knows none of it, and never asked for there', async () => {
        vi.mocked(engine.supportsTaughtTasks).mockResolvedValue(false)
        expect(await listTaughtTasksAction('agent')).toBeNull()
        expect(engine.listTaughtTasks).not.toHaveBeenCalled()
        expect(await startTeachingAction('agent')).toMatchObject({ ok: false, code: 'desktopNeedsUpdate' })
    })

    it('fail when the machine does not answer, instead of passing for one that knows none of it', async () => {
        vi.mocked(engine.requireEngineCapabilities).mockRejectedValueOnce(new Error('no answer'))
        await expect(listTaughtTasksAction('agent')).rejects.toThrow('no answer')
    })

    it('reads a deleted task as null, and lets any other failure out', async () => {
        vi.mocked(engine.readTaughtTask).mockRejectedValueOnce(refused(404))
        expect(await readTaughtTaskAction('agent', 'gone')).toBeNull()
        vi.mocked(engine.readTaughtTask).mockRejectedValueOnce(refused(500))
        await expect(readTaughtTaskAction('agent', 'gone')).rejects.toThrow()
    })

    it('writes the card in the conversation it was asked from', async () => {
        vi.mocked(engine.startTeaching).mockResolvedValue({ startedAt: 'now', steps: [] })
        expect(await startTeachingAction('agent', { sessionId: 'session', again: 'new-event' })).toEqual({ ok: true, teaching: { startedAt: 'now', steps: [] } })
        expect(cardPlaceIn).toHaveBeenCalledWith(target, 'session', 'showTask')
        expect(engine.startTeaching).toHaveBeenCalledWith(conn, 'engine-agent', { card, again: 'new-event' })
    })

    it.each([
        [400, 'taughtTaskChanged'],
        [403, 'coworkerBrowserOff'],
        [404, 'taughtTaskGone'],
        [409, 'coworkerScreenBusy'],
        [502, 'desktopUnreachable'],
    ])('says why the machine refused (%i)', async (status, code) => {
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.mocked(engine.saveTaughtTask).mockRejectedValue(refused(status))
        expect(await saveTaughtTaskAction('agent', 'new-event', { name: 'New event', changing: [] })).toMatchObject({ ok: false, code })
    })

    it('runs one under its name and gives the conversation its steps are written in', async () => {
        vi.mocked(engine.readTaughtTask).mockResolvedValue({ name: 'New event' } as never)
        vi.mocked(engine.runTaughtTask).mockResolvedValue({ sessionId: 'engine-session', toolCallId: 'call-1' })
        vi.mocked(conversationOfRun).mockResolvedValue('session-row')
        expect(await runTaughtTaskAction('agent', 'new-event', { Starts: 'Feb 2, 2027' }, 'session')).toEqual({ ok: true, conversationId: 'session-row', toolCallId: 'call-1' })
        expect(cardPlaceIn).toHaveBeenCalledWith(target, 'session', 'runMessage:New event')
        expect(engine.runTaughtTask).toHaveBeenCalledWith(conn, 'engine-agent', 'new-event', { values: { Starts: 'Feb 2, 2027' }, card })
    })
})
