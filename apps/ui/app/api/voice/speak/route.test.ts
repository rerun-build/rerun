import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/voice/call-token', () => ({ readCallToken: () => ({ workspaceId: 7, agentId: 'agent-scout', callId: 'call-1' }) }))

const captured = vi.hoisted(() => vi.fn(async () => {}))
vi.mock('@rerun/analytics/server', () => ({ captureServer: captured }))

const upstream = vi.hoisted(() => vi.fn<typeof import('@/lib/ai/speak').speechStream>())
vi.mock('@/lib/ai/speak', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/ai/speak')>()), speechAvailable: () => true, speechStream: upstream }))

const { GET } = await import('./route')
const { SpeechFailure } = await import('@/lib/ai/speak')

function ask(text: string): Promise<Response> {
    return GET(new Request(`http://hub/api/voice/speak?token=t&voice=en-hope&lang=en&text=${encodeURIComponent(text)}`))
}

async function heard(res: Response): Promise<string> {
    try {
        return `${(await res.arrayBuffer()).byteLength} bytes`
    } catch (err) {
        return err instanceof Error ? err.message : String(err)
    }
}

function audio(): ReadableStream<Uint8Array> {
    return new ReadableStream({
        start(controller) {
            controller.enqueue(new Uint8Array([1, 2, 3]))
            controller.close()
        },
    })
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0))

beforeEach(() => {
    upstream.mockReset()
    captured.mockClear()
})

describe('GET /api/voice/speak', () => {
    it('counts the characters of a sentence once it streamed whole, for the call that asked', async () => {
        upstream.mockResolvedValue(audio())
        expect(await heard(await ask('The figures are in.'))).toBe('3 bytes')
        expect(captured).toHaveBeenCalledTimes(1)
        expect(captured).toHaveBeenCalledWith('workspace:7', 'voice_synthesized', { characters: 19, source: 'call', voice: 'en-hope', model: 'eleven_flash_v2_5', call_id: 'call-1' }, { workspaceId: 7, anonymous: true })
    })

    it('counts nothing for a sentence that failed', async () => {
        upstream.mockRejectedValue(new SpeechFailure(401, 'invalid key'))
        expect(await heard(await ask('Nobody pays for this one.'))).toBe('Speech failed')
        expect(captured).not.toHaveBeenCalled()
    })

    it('asks ElevenLabs again for a sentence whose last generation failed', async () => {
        upstream.mockRejectedValueOnce(new Error('Speech failed (500)')).mockResolvedValue(audio())
        expect(await heard(await ask('The report is ready.'))).toBe('Speech failed')
        expect(await heard(await ask('The report is ready.'))).toBe('3 bytes')
        expect(upstream).toHaveBeenCalledTimes(2)
    })

    it('never runs more than 5 generations at once, and every sentence is still said', async () => {
        const running = new Set<() => void>()
        let peak = 0
        upstream.mockImplementation(async () => {
            let finish = () => {}
            const stream = new ReadableStream<Uint8Array>({
                start(controller) {
                    controller.enqueue(new Uint8Array([1]))
                    finish = () => {
                        running.delete(finish)
                        controller.close()
                    }
                },
            })
            running.add(finish)
            peak = Math.max(peak, running.size)
            return stream
        })
        const sentences = Array.from({ length: 8 }, (_, n) => `Point number ${n + 1} of the list.`)
        let done = 0
        const said = Promise.all((await Promise.all(sentences.map(ask))).map(res => heard(res).finally(() => done++)))
        for (let round = 0; round < 50 && done < sentences.length; round++) {
            await tick()
            running.values().next().value?.()
        }
        expect(await said).toEqual(sentences.map(() => '1 bytes'))
        expect(upstream).toHaveBeenCalledTimes(8)
        expect(peak).toBeLessThanOrEqual(5)
    })

    it('lets a generation that hangs go after 20 s, and the next sentence takes its place', async () => {
        const timers: AbortController[] = []
        const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => {
            const timer = new AbortController()
            timers.push(timer)
            return timer.signal
        })
        upstream.mockImplementation(async (_text, _voice, _language, _previous, signal) => {
            return new ReadableStream<Uint8Array>({
                start(controller) {
                    signal?.addEventListener('abort', () => controller.error(new Error('The operation timed out')))
                },
            })
        })
        try {
            const sentences = Array.from({ length: 6 }, (_, n) => `Hanging sentence ${n + 1}.`)
            const answers = await Promise.all(sentences.map(ask))
            await tick()
            expect(upstream).toHaveBeenCalledTimes(5)
            expect(timeout).toHaveBeenCalledWith(20_000)
            timers[0]!.abort()
            expect(await heard(answers[0]!)).toBe('Speech failed')
            await tick()
            expect(upstream).toHaveBeenCalledTimes(6)
            timers.slice(1).forEach(timer => timer.abort())
            await Promise.all(answers.slice(1).map(heard))
        } finally {
            timeout.mockRestore()
        }
    })

    it('keeps a refusal ElevenLabs would repeat, instead of asking it again for every read', async () => {
        upstream.mockRejectedValueOnce(new SpeechFailure(401, 'invalid_api_key')).mockResolvedValue(audio())
        expect(await heard(await ask('The key was revoked.'))).toBe('Speech failed')
        expect(await heard(await ask('The key was revoked.'))).toBe('Speech failed')
        expect(upstream).toHaveBeenCalledOnce()
    })

    it('says a sentence once for both reads of the phone player', async () => {
        upstream.mockResolvedValue(audio())
        const [probe, read] = await Promise.all([ask('Sarah answered this morning.'), ask('Sarah answered this morning.')])
        expect([await heard(probe), await heard(read)]).toEqual(['3 bytes', '3 bytes'])
        expect(upstream).toHaveBeenCalledOnce()
    })
})
