import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { RunContext } from '../../runtime/context.js'
import { runTool } from '../__fixtures__/run-tool.js'
import type { PaidCallOutput } from './paid-data.js'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-paid-media-'))
process.env.RERUN_API_KEY = 'engine-secret'
process.env.RERUN_HUB_BASE_URL = 'https://hub.example.test/'

const { afterEach, beforeEach, describe, expect, it, vi } = await import('vitest')

const consent = vi.hoisted(() => ({
    value: { granted: true, approvalId: 'approval-1' } as { granted: true; approvalId: string | null } | { granted: false; reason: string },
    spent: [] as [string | null, number][],
    reserved: [] as number[],
    settled: [] as [string | null, number, number][],
}))

vi.mock('./spend-consent.js', () => ({
    checkSpendConsent: async (_ctx: unknown, reserveMicros = 0) => {
        consent.reserved.push(reserveMicros)
        return consent.value
    },
    recordSpend: (id: string | null, micros: number) => consent.spent.push([id, micros]),
    settleSpend: (id: string | null, reserved: number, billed: number) => consent.settled.push([id, reserved, billed]),
}))

const { paidDataTools } = await import('./paid-data.js')
const { workspaceDir } = await import('../../config/paths.js')
const { forgetPriceMultiplier } = await import('../../paid-data/price.js')

const originalFetch = globalThis.fetch
const ctx = { agent: { id: 'prospector', env: {}, config: { tools: { requestApproval: true }, paidDataAlwaysAllow: false } }, sessionId: 's1', logger: { warn: () => {} } } as unknown as RunContext

async function buy(capability: string, params: Record<string, unknown>, toolCallId = 'call-1'): Promise<PaidCallOutput> {
    return await runTool(paidDataTools(ctx).paid_data, { capability, params }, { toolCallId, messages: [] })
}

beforeEach(() => {
    consent.value = { granted: true, approvalId: 'approval-1' }
    consent.spent = []
    consent.reserved = []
    consent.settled = []
})

afterEach(() => {
    globalThis.fetch = originalFetch
})

describe('a media generation', () => {
    const MP4 = Buffer.from('fake mp4 bytes')

    function hub(routes: { start: unknown; polls?: unknown[]; startStatus?: number; file?: Buffer; fileType?: string }) {
        const polls = [...(routes.polls ?? [])]
        const fn = vi.fn(async (url: string, init?: RequestInit) => {
            if (url.endsWith('/api/paid-data') && init?.method !== 'POST') return Response.json({ enabled: true, priceMultiplier: 2 })
            if (url.endsWith('/api/paid-data')) return Response.json(routes.start, { status: routes.startStatus ?? 200 })
            if (url.endsWith('/api/paid-data/task')) {
                const body = (polls.shift() ?? { outcome: 'pending', costMicros: 0 }) as { error?: string }
                return Response.json(body, { status: body.error ? 422 : 200 })
            }
            return new Response(new Uint8Array(routes.file ?? MP4), { headers: { 'content-type': routes.fileType ?? 'video/mp4' } })
        })
        globalThis.fetch = fn as unknown as typeof fetch
        return fn
    }

    const posts = (fetchMock: ReturnType<typeof hub>) => (fetchMock.mock.calls as unknown as [string, RequestInit | undefined][]).filter(([, init]) => init?.method === 'POST')

    beforeEach(() => forgetPriceMultiplier())
    afterEach(() => vi.useRealTimers())

    it('waits for the task, bills it once made, and saves the video in the coworker files', async () => {
        vi.useFakeTimers()
        const fetchMock = hub({
            start: { outcome: 'pending', task: 'treg-call-42', costMicros: 0, servedBy: 'replicate.video-gen.seedance-1-lite' },
            polls: [{ outcome: 'pending', costMicros: 0 }, { outcome: 'ok', media: { url: 'https://replicate.delivery/x/shot.mp4' }, costMicros: 180_000 }],
        })

        const pending = buy('video.generate', { prompt: 'a bottle on a table', duration: 5 }, 'tool-shot')
        await vi.advanceTimersByTimeAsync(15_000)
        const output = await pending

        expect(output).toMatchObject({ status: 'found', billedMicros: 180_000, servedBy: 'replicate.video-gen.seedance-1-lite' })
        expect(output.saved).toMatch(/^generated-media\/video-generate-\d{4}-\d{2}-\d{2}-.*\.mp4$/)
        expect(output.message).toContain('Made (5 s).')
        expect(output.message).toContain('card_file')
        expect(readFileSync(resolve(workspaceDir('prospector'), output.saved ?? ''))).toEqual(MP4)
        // 5 s at 720p, times the hub's multiplier, held from the start, then traded for the real bill.
        expect(consent.reserved).toEqual([360_000])
        expect(consent.settled).toEqual([['approval-1', 360_000, 180_000]])
        expect(consent.spent).toEqual([])

        const [[startUrl, startInit], [, pollInit]] = posts(fetchMock)
        expect(startUrl).toBe('https://hub.example.test/api/paid-data')
        expect(JSON.parse(String(startInit?.body))).toEqual({ capability: 'video.generate', params: { prompt: 'a bottle on a table', duration: 5, resolution: '720p', aspect_ratio: '16:9' } })
        expect(JSON.parse(String(pollInit?.body))).toEqual({ task: 'treg-call-42' })
    })

    it('saves a track the provider answers inline, without polling', async () => {
        const fetchMock = hub({ start: { outcome: 'ok', media: { base64: Buffer.from('ID3 mp3').toString('base64'), mimeType: 'audio/mpeg' }, costMicros: 40_000, callId: 'treg-call-7' } })

        const output = await buy('music.generate', { prompt: 'upbeat electronic, instrumental' }, 'tool-music')

        expect(output).toMatchObject({ status: 'found', billedMicros: 40_000 })
        expect(output.saved).toMatch(/\.mp3$/)
        expect(readFileSync(resolve(workspaceDir('prospector'), output.saved ?? ''), 'utf8')).toBe('ID3 mp3')
        expect(posts(fetchMock)).toHaveLength(1)
    })

    it('makes a GPT image at the quality asked and saves it as a PNG', async () => {
        vi.useFakeTimers()
        const fetchMock = hub({
            start: { outcome: 'pending', task: 'treg-call-gpt', costMicros: 0, servedBy: 'replicate.image-gen.gpt-image-2-5-flare' },
            polls: [{ outcome: 'ok', media: { url: 'https://replicate.delivery/x/poster.png' }, costMicros: 256_000 }],
            file: Buffer.from('fake png bytes'),
            fileType: 'image/png',
        })

        const pending = buy('image.gpt.generate', { prompt: 'a poster that reads "Open"', quality: 'high' }, 'tool-poster')
        await vi.advanceTimersByTimeAsync(5_000)
        const output = await pending

        expect(output).toMatchObject({ status: 'found', billedMicros: 256_000 })
        expect(output.saved).toMatch(/^generated-media\/image-gpt-generate-\d{4}-\d{2}-\d{2}-.*\.png$/)
        // One high image, times the hub's multiplier.
        expect(consent.reserved).toEqual([256_000])
        const [[, startInit]] = posts(fetchMock)
        expect(JSON.parse(String(startInit?.body))).toEqual({ capability: 'image.gpt.generate', params: { prompt: 'a poster that reads "Open"', quality: 'high', aspect_ratio: '1:1', background: 'auto' } })
    })

    it('bills nothing when the generation fails, and says to change the prompt', async () => {
        vi.useFakeTimers()
        hub({ start: { outcome: 'pending', task: 'treg-call-9', costMicros: 0 }, polls: [{ error: 'flagged as sensitive', costMicros: 0 }] })

        const pending = buy('video.generate', { prompt: 'something refused' })
        await vi.advanceTimersByTimeAsync(5_000)
        const output = await pending

        expect(output).toMatchObject({ status: 'failed', billedMicros: 0 })
        expect(output.message).toContain('flagged as sensitive')
        expect(output.message).toContain('Change the prompt')
        expect(consent.settled).toEqual([['approval-1', 360_000, 0]])
    })

    it('stops waiting after the wait, unbilled, and says not to start it again', async () => {
        vi.useFakeTimers()
        hub({ start: { outcome: 'pending', task: 'treg-call-slow', costMicros: 0 } })

        const pending = buy('video.sound.generate', { prompt: 'a founder says hello' })
        await vi.advanceTimersByTimeAsync(16 * 60_000)
        const output = await pending

        expect(output).toMatchObject({ status: 'pending', billedMicros: 0 })
        expect(output.message).toContain('Do not start it again')
        // 8 s with sound, times 2: still held, the hub bills it once it is made.
        expect(consent.settled).toEqual([['approval-1', 2_400_000, 2_400_000]])
    })

    it('names the params key when the inputs came under another one', async () => {
        const fetchMock = hub({ start: {} })

        const output = await runTool(paidDataTools(ctx).paid_data, { capability: 'video.generate', inputs: { prompt: 'a bottle' } }, { toolCallId: 'call-1', messages: [] })

        expect(output).toMatchObject({ status: 'not_run', billedMicros: 0 })
        expect(output.message).toContain('The inputs came under "inputs": put them under "params"')
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('runs nothing before the user approved the spend', async () => {
        consent.value = { granted: false, reason: 'Not run: approve first.' }
        const fetchMock = hub({ start: {} })

        expect(await buy('image.generate', { prompt: 'a logo' })).toMatchObject({ status: 'not_run', billedMicros: 0 })
        expect(posts(fetchMock)).toHaveLength(0)
    })
})
