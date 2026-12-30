import { beforeEach, describe, expect, it, vi } from 'vitest'

import { resolveAgentTargetForTrigger } from '@/app/api/_services/chat.service'
import { answeredBeforeSleep, holdSignal } from '@/app/api/_services/held-signals.service'
import { fireTrigger } from '@/lib/engine/client'
import { emitCoworkerEvent } from '@/lib/webhooks/hub-events'
import { MAX_TRIGGER_BODY_BYTES } from '@/lib/triggers/webhook'
import { workspaceFeaturesOf } from '@/lib/workspace/features.server'
import { FULL_ACCESS } from '@rerun/contracts'
import { GET, HEAD, OPTIONS, POST } from './route'

vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTargetForTrigger: vi.fn() }))
vi.mock('@/app/api/_services/held-signals.service', () => ({ answeredBeforeSleep: vi.fn(), holdSignal: vi.fn() }))
vi.mock('@/lib/engine/client', () => ({ fireTrigger: vi.fn() }))
vi.mock('@/lib/webhooks/hub-events', () => ({ emitCoworkerEvent: vi.fn() }))
vi.mock('next/server', () => ({ after: (task: () => unknown) => task() }))
vi.mock('@/lib/workspace/features.server', () => ({ workspaceFeaturesOf: vi.fn() }))

const target = { engineAgentId: 'engine-agent', conn: { baseUrl: 'https://engine.test', apiKey: 'box-key', workspaceId: 1 } }

function context(params: Partial<{ agentId: string; slug: string; token: string }> = {}) {
    return { params: Promise.resolve({ agentId: 'agent-1', slug: 'new-lead', token: 'secret-token', ...params }) }
}

function request(init: RequestInit = {}, search = '') {
    return new Request(`https://rerun.test/api/t/agent-1/new-lead/secret-token${search}`, { method: 'POST', ...init })
}

describe('/api/t/[agentId]/[slug]/[token]', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.spyOn(console, 'info').mockImplementation(() => {})
        vi.spyOn(console, 'error').mockImplementation(() => {})
        vi.mocked(resolveAgentTargetForTrigger).mockResolvedValue(target)
        vi.mocked(fireTrigger).mockResolvedValue({ status: 200, fired: true, runId: 'run-1', sessionId: 'session-1' })
        vi.mocked(workspaceFeaturesOf).mockResolvedValue(FULL_ACCESS)
    })

    it('answers 404 without waking the coworker when its organization closed incoming webhooks', async () => {
        vi.mocked(workspaceFeaturesOf).mockResolvedValue({ ...FULL_ACCESS, triggers: false })
        const response = await POST(request({ body: '{}' }), context())

        expect(response.status).toBe(404)
        expect(workspaceFeaturesOf).toHaveBeenCalledWith(1)
        expect(fireTrigger).not.toHaveBeenCalled()
        expect(emitCoworkerEvent).not.toHaveBeenCalled()
    })

    it('still fires when only routines are closed', async () => {
        vi.mocked(workspaceFeaturesOf).mockResolvedValue({ ...FULL_ACCESS, routines: false })
        expect((await POST(request({ body: '{}' }), context())).status).toBe(200)
        expect(fireTrigger).toHaveBeenCalledOnce()
    })

    it('forwards the caller request to the engine and answers with the run id', async () => {
        const response = await POST(request({ body: '{"email":"a@b.c"}', headers: { 'content-type': 'application/json' } }, '?source=form'), context())

        expect(response.status).toBe(200)
        expect(await response.json()).toEqual({ runId: 'run-1', sessionId: 'session-1', trigger: 'new-lead' })
        expect(emitCoworkerEvent).toHaveBeenCalledOnce()
        expect(fireTrigger).toHaveBeenCalledWith(
            target.conn,
            'engine-agent',
            'new-lead',
            { token: 'secret-token', method: 'POST', query: 'source=form', contentType: 'application/json', body: '{"email":"a@b.c"}', bodyBytes: 17, headers: { 'content-type': 'application/json' } },
            expect.any(AbortSignal),
        )
    })

    it('tells the caller a run queued behind its busy conversation', async () => {
        vi.mocked(fireTrigger).mockResolvedValue({ status: 202, fired: true, runId: 'run-2', sessionId: 'session-1', queued: true })
        const response = await POST(request({ body: '{}' }), context())

        expect(await response.json()).toEqual({ runId: 'run-2', sessionId: 'session-1', trigger: 'new-lead', queued: true })
        expect(emitCoworkerEvent).toHaveBeenCalledOnce()
    })

    it('forwards the headers a trigger may verify, never the cookies', async () => {
        const headers = { 'content-type': 'application/json', 'x-subscribr-signature': 'sha256=abc', 'x-subscribr-delivery': 'del_1', cookie: 'sb-access-token=secret' }
        await POST(request({ body: '{}', headers }), context())

        const forwarded = vi.mocked(fireTrigger).mock.calls[0][3].headers
        expect(forwarded).toMatchObject({ 'x-subscribr-signature': 'sha256=abc', 'x-subscribr-delivery': 'del_1' })
        expect(forwarded).not.toHaveProperty('cookie')
    })

    it('answers 200 to a delivery the engine already took in, without a run id or an event', async () => {
        vi.mocked(fireTrigger).mockResolvedValue({ status: 200, fired: false, duplicate: true })
        const response = await POST(request({ body: '{}' }), context())

        expect(response.status).toBe(200)
        expect(await response.json()).toEqual({ trigger: 'new-lead' })
        expect(emitCoworkerEvent).not.toHaveBeenCalled()
    })

    it.each(['Bad_Slug', '-leading-dash', 'a'.repeat(65), 'has/slash'])('answers 404 for the malformed slug %s without resolving the agent', async slug => {
        const response = await POST(request(), context({ slug }))

        expect(response.status).toBe(404)
        expect(resolveAgentTargetForTrigger).not.toHaveBeenCalled()
        expect(fireTrigger).not.toHaveBeenCalled()
    })

    it('answers 404 when the token segment is empty', async () => {
        const response = await POST(request(), context({ token: '' }))

        expect(response.status).toBe(404)
        expect(fireTrigger).not.toHaveBeenCalled()
    })

    it.each([
        ['a Slack unfurl', { 'user-agent': 'Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)' }],
        ['a browser prefetch', { 'sec-purpose': 'prefetch' }],
        ['a page navigation', { 'sec-fetch-dest': 'document' }],
    ])('answers 204 to %s and fires nothing', async (_label, headers) => {
        const response = await GET(request({ method: 'GET', headers }), context())

        expect(response.status).toBe(204)
        expect(resolveAgentTargetForTrigger).not.toHaveBeenCalled()
        expect(fireTrigger).not.toHaveBeenCalled()
    })

    it.each(['Mattermost-Bot/1.1', 'Slackbot 1.0 (+https://api.slack.com/robots)'])('fires a POST from %s, a server that calls itself a bot', async userAgent => {
        const response = await POST(request({ body: '{"text":"marathon test"}', headers: { 'user-agent': userAgent, 'content-type': 'application/json' } }), context())

        expect(response.status).toBe(200)
        expect(fireTrigger).toHaveBeenCalledOnce()
    })

    it('refuses a body over the size limit with 413 before resolving the agent', async () => {
        const response = await POST(request({ body: 'x'.repeat(MAX_TRIGGER_BODY_BYTES + 1) }), context())

        expect(response.status).toBe(413)
        expect(resolveAgentTargetForTrigger).not.toHaveBeenCalled()
        expect(fireTrigger).not.toHaveBeenCalled()
    })

    it('measures the size limit in bytes, not characters', async () => {
        const response = await POST(request({ body: 'é'.repeat(MAX_TRIGGER_BODY_BYTES / 2 + 1) }), context())

        expect(response.status).toBe(413)
    })

    it('accepts a body exactly at the size limit', async () => {
        const response = await POST(request({ body: 'x'.repeat(MAX_TRIGGER_BODY_BYTES) }), context())

        expect(response.status).toBe(200)
    })

    it('refuses a declared Content-Length over the size limit before reading the body', async () => {
        const req = request({ body: 'small', headers: { 'content-length': String(MAX_TRIGGER_BODY_BYTES + 1) } })

        const response = await POST(req, context())

        expect(response.status).toBe(413)
        expect(req.bodyUsed).toBe(false)
        expect(resolveAgentTargetForTrigger).not.toHaveBeenCalled()
    })

    it('refuses a streamed body that outgrows its declared Content-Length', async () => {
        const chunk = new Uint8Array(64 * 1024)
        let sent = 0
        const body = new ReadableStream<Uint8Array>({
            pull(controller) {
                if (sent >= 4 * MAX_TRIGGER_BODY_BYTES) return controller.close()
                sent += chunk.byteLength
                controller.enqueue(chunk)
            },
        })
        const req = request({ body, headers: { 'content-length': '10' }, duplex: 'half' } as RequestInit)

        const response = await POST(req, context())

        expect(response.status).toBe(413)
        expect(sent).toBeLessThanOrEqual(MAX_TRIGGER_BODY_BYTES + 2 * chunk.byteLength)
        expect(fireTrigger).not.toHaveBeenCalled()
    })

    it('answers 404 for an agent that cannot be resolved', async () => {
        vi.mocked(resolveAgentTargetForTrigger).mockResolvedValue(null)

        const response = await POST(request(), context())

        expect(response.status).toBe(404)
        expect(fireTrigger).not.toHaveBeenCalled()
    })

    it('relays the methods the trigger accepts in the Allow header when the engine answers 405', async () => {
        vi.mocked(fireTrigger).mockResolvedValue({ status: 405, fired: false, allow: ['POST', 'PUT'] })

        const response = await GET(request({ method: 'GET' }), context())

        expect(response.status).toBe(405)
        expect(response.headers.get('Allow')).toBe('POST, PUT')
    })

    it('answers 405 without an Allow header when the engine names no method', async () => {
        vi.mocked(fireTrigger).mockResolvedValue({ status: 405, fired: false })

        const response = await GET(request({ method: 'GET' }), context())

        expect(response.status).toBe(405)
        expect(response.headers.get('Allow')).toBeNull()
    })

    it.each([401, 403, 404, 500])('hides an engine %i behind an opaque 404', async status => {
        vi.mocked(fireTrigger).mockResolvedValue({ status, fired: false })

        const response = await POST(request(), context())

        expect(response.status).toBe(404)
        expect(await response.json()).toEqual({ error: 'Not found' })
    })

    it('answers 404 when the engine accepts the call without a run id', async () => {
        vi.mocked(fireTrigger).mockResolvedValue({ status: 200, fired: false })

        const response = await POST(request(), context())

        expect(response.status).toBe(404)
        expect(emitCoworkerEvent).not.toHaveBeenCalled()
    })

    it('answers a held message as an accepted call, without the ids of its conversation', async () => {
        vi.mocked(fireTrigger).mockResolvedValue({ fired: false, status: 202, sessionId: 'session-1', held: true })

        const response = await POST(request(), context())

        expect(response.status).toBe(200)
        expect(await response.json()).toEqual({ trigger: expect.any(String) })
    })

    it('gives a caller the trigger verified the conversation of its held message', async () => {
        vi.mocked(fireTrigger).mockResolvedValue({ fired: false, status: 202, sessionId: 'session-1', held: true, verified: true })

        const response = await POST(request(), context())

        expect(response.status).toBe(200)
        expect(await response.json()).toEqual({ runId: null, sessionId: 'session-1', trigger: expect.any(String), held: true })
        expect(emitCoworkerEvent).not.toHaveBeenCalled()
    })

    it('hides an engine failure behind an opaque 404', async () => {
        vi.mocked(fireTrigger).mockRejectedValue(new Error('connect ECONNREFUSED 10.0.0.4:3000'))

        const response = await POST(request(), context())

        expect(response.status).toBe(404)
        expect(await response.text()).not.toContain('ECONNREFUSED')
    })

    it('never fires the trigger on HEAD', () => {
        const response = HEAD()

        expect(response.status).toBe(200)
        expect(resolveAgentTargetForTrigger).not.toHaveBeenCalled()
        expect(fireTrigger).not.toHaveBeenCalled()
    })

    it('never fires the trigger on OPTIONS', () => {
        const response = OPTIONS()

        expect(response.status).toBe(204)
        expect(resolveAgentTargetForTrigger).not.toHaveBeenCalled()
        expect(fireTrigger).not.toHaveBeenCalled()
    })

    describe('while the workspace sleeps', () => {
        beforeEach(() => {
            vi.mocked(resolveAgentTargetForTrigger).mockResolvedValue({ engineAgentId: 'engine-agent', asleepWorkspaceId: 1 })
            vi.mocked(answeredBeforeSleep).mockResolvedValue(true)
            vi.mocked(holdSignal).mockResolvedValue()
        })

        it('keeps the call whole and answers that it is queued', async () => {
            const response = await POST(request({ body: '{"email":"a@b.c"}', headers: { 'content-type': 'application/json' } }, '?source=form'), context())

            expect(response.status).toBe(200)
            expect(await response.json()).toEqual({ runId: null, sessionId: null, trigger: 'new-lead', queued: true })
            const call = { token: 'secret-token', method: 'POST', query: 'source=form', contentType: 'application/json', body: '{"email":"a@b.c"}', bodyBytes: 17, headers: { 'content-type': 'application/json' } }
            expect(holdSignal).toHaveBeenCalledWith(1, { kind: 'trigger', engineAgentId: 'engine-agent', slug: 'new-lead', call })
            expect(fireTrigger).not.toHaveBeenCalled()
            expect(emitCoworkerEvent).not.toHaveBeenCalled()
        })

        it('answers 404 to an address its machine never answered at, and wakes nobody', async () => {
            vi.mocked(answeredBeforeSleep).mockResolvedValue(false)
            const response = await POST(request({ body: '{}' }), context())

            expect(response.status).toBe(404)
            expect(answeredBeforeSleep).toHaveBeenCalledWith(1, 'engine-agent', 'new-lead', 'secret-token')
            expect(holdSignal).not.toHaveBeenCalled()
        })

        it('answers 404 when its organization closed incoming webhooks', async () => {
            vi.mocked(workspaceFeaturesOf).mockResolvedValue({ ...FULL_ACCESS, triggers: false })
            expect((await POST(request({ body: '{}' }), context())).status).toBe(404)
            expect(holdSignal).not.toHaveBeenCalled()
        })

        it('asks the caller to come back when the call could not be kept', async () => {
            vi.mocked(holdSignal).mockRejectedValue(new Error('full'))
            const response = await POST(request({ body: '{}' }), context())

            expect(response.status).toBe(503)
            expect(response.headers.get('Retry-After')).toBe('60')
        })
    })
})
