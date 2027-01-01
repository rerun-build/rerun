import { setBestEffortReporter } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { POST } from './route'

vi.mock('@/app/api/_auth/ownership', () => ({ requireWorkspaceId: vi.fn(async () => 7) }))
vi.mock('@/lib/workspace/ai-data.server', () => ({ workspaceAiRegion: vi.fn(async () => 'global') }))

const sendVoiceMessage = () => POST(new Request('https://hub.test/api/voice/transcribe?format=m4a', { method: 'POST', body: new Uint8Array([1, 2, 3]) }))

describe('POST /api/voice/transcribe', () => {
    const report = vi.fn()

    beforeEach(() => {
        vi.stubEnv('OPENROUTER_API_KEY', 'hub-key')
        setBestEffortReporter(report)
        report.mockClear()
    })

    afterEach(() => {
        setBestEffortReporter(null)
        vi.unstubAllEnvs()
        vi.unstubAllGlobals()
    })

    it('reports a voice message the provider refused, without its audio', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => new Response('Invalid transcription request (audio).', { status: 400 })))
        const res = await sendVoiceMessage()
        expect(res.status).toBe(502)
        expect(await res.json()).toMatchObject({ code: 'transcriptionFailedBecause' })
        expect(report).toHaveBeenCalledOnce()
        expect(report).toHaveBeenCalledWith(expect.objectContaining({ code: 'transcriptionFailedBecause' }), 'voice message not transcribed', { workspaceId: 7, format: 'm4a', bytes: 3 })
    })

    it('reports nothing when the message is transcribed', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ text: 'Call me back.' })))
        const res = await sendVoiceMessage()
        expect(await res.json()).toEqual({ text: 'Call me back.' })
        expect(report).not.toHaveBeenCalled()
    })
})
