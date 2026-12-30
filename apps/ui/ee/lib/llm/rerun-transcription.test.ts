import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ensureCurrentPeriod, getWorkspaceBudgetByEngineKey, hasRemainingBudget, recordRerunUsage } from '@/ee/services/rerunBudget.service'
import { POST } from './rerun-transcription'
import { endlessBody, streamedRequest } from '@/test/endless-body'

vi.mock('next/server', () => ({ after: (fn: () => void) => fn() }))
vi.mock('@/ee/services/budgetNotification.service', () => ({ notifyBudgetExhausted: vi.fn() }))
vi.mock('@/lib/workspace/ai-data.server', () => ({ workspaceAiRegion: vi.fn(async () => 'global') }))
vi.mock('@/ee/services/rerunBudget.service', () => ({
    ensureCurrentPeriod: vi.fn(async (b: unknown) => b),
    getWorkspaceBudgetByEngineKey: vi.fn(),
    hasRemainingBudget: vi.fn(() => true),
    recordRerunUsage: vi.fn(async () => undefined),
    RERUN_CREDIT_PAUSED_ERROR: 'rerun_credit_paused',
}))

const BODY = { input_audio: { data: 'UklGRg==', format: 'wav' } }
const post = (token = 'box-7', body: unknown = BODY) =>
    POST(new Request('https://hub.test/api/llm/audio/transcriptions?agent=scout', { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) }))

describe('POST /api/llm/audio/transcriptions on Rerun Cloud', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.stubEnv('OPENROUTER_API_KEY', 'hub-key')
        vi.mocked(getWorkspaceBudgetByEngineKey).mockImplementation(async token => (token === 'box-7' ? ({ workspaceId: 7, paused: false } as Awaited<ReturnType<typeof getWorkspaceBudgetByEngineKey>>) : null))
        vi.mocked(ensureCurrentPeriod).mockImplementation(async b => b)
        vi.mocked(hasRemainingBudget).mockReturnValue(true)
        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ text: 'Hello', segments: [], usage: { cost: 0.0012 } })))
    })
    afterEach(() => {
        vi.unstubAllEnvs()
        vi.unstubAllGlobals()
    })

    it('transcribes and bills the credit what the provider charged', async () => {
        const res = await post()
        expect(res.status).toBe(200)
        expect(await res.json()).toMatchObject({ text: 'Hello' })
        expect(recordRerunUsage).toHaveBeenCalledWith(expect.objectContaining({ workspaceId: 7, engineAgentId: 'scout', costMicros: 1200, tier: null }))
    })

    it('transcribes nothing where the organization closed the credit', async () => {
        vi.mocked(getWorkspaceBudgetByEngineKey).mockResolvedValue({ workspaceId: 7, closed: true } as Awaited<ReturnType<typeof getWorkspaceBudgetByEngineKey>>)
        expect((await post()).status).toBe(402)
        expect(fetch).not.toHaveBeenCalled()
    })

    it('refuses a window that never ends without reading past the largest one it takes', async () => {
        const body = endlessBody()
        const res = await POST(streamedRequest('https://hub.test/api/llm/audio/transcriptions?agent=scout', body.stream, { authorization: 'Bearer box-7' }))
        expect(res.status).toBe(400)
        expect(body.pulled()).toBeLessThan(5 * 1024 * 1024)
        expect(fetch).not.toHaveBeenCalled()
    })

    it('refuses an unknown box, a workspace out of credit and a malformed window', async () => {
        expect((await post('stranger')).status).toBe(401)
        vi.mocked(hasRemainingBudget).mockReturnValueOnce(false)
        expect((await post()).status).toBe(402)
        expect((await post('box-7', { input_audio: { data: '', format: 'wav' } })).status).toBe(400)
        expect(recordRerunUsage).not.toHaveBeenCalled()
    })
})
