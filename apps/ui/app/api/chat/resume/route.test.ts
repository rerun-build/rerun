import { resolveRunTarget } from '@/app/api/_services/chat.service'
import { reconnectRun } from '@/lib/engine/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from './route'

vi.mock('@/app/api/_services/chat.service', () => ({ resolveRunTarget: vi.fn() }))
vi.mock('@/lib/engine/client', () => ({ reconnectRun: vi.fn() }))

const conn = { baseUrl: 'https://engine.test', apiKey: 'k' }

function resume(query = 'agentId=agent&runId=run-1') {
    return GET(new Request(`https://rerun.test/api/chat/resume?${query}`))
}

describe('GET /api/chat/resume', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(resolveRunTarget).mockResolvedValue({ engineAgentId: 'engine-agent', conn } as Awaited<ReturnType<typeof resolveRunTarget>>)
    })

    it('streams the run back as the engine sends it', async () => {
        const events = 'data: {"type":"text-delta","delta":"hi"}\n\n'
        vi.mocked(reconnectRun).mockResolvedValue(new Response(events, { headers: { 'content-type': 'text/event-stream', 'x-vercel-ai-ui-message-stream': 'v1' } }))

        const response = await resume()

        expect(response.status).toBe(200)
        expect(response.headers.get('Content-Type')).toBe('text/event-stream')
        expect(response.headers.get('x-vercel-ai-ui-message-stream')).toBe('v1')
        expect(await response.text()).toBe(events)
        expect(reconnectRun).toHaveBeenCalledWith(conn, 'engine-agent', 'run-1')
    })

    it('answers a stream of events whatever type the engine labels it with', async () => {
        vi.mocked(reconnectRun).mockResolvedValue(new Response('<script>document.title = "x"</script>', { headers: { 'content-type': 'text/html; charset=utf-8' } }))

        const response = await resume()

        expect(response.headers.get('Content-Type')).toBe('text/event-stream')
        expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
        expect(response.headers.get('Content-Disposition')).toBeNull()
    })

    it('answers 204 when there is nothing to resume', async () => {
        vi.mocked(reconnectRun).mockResolvedValue(new Response(null, { status: 204 }))
        expect((await resume()).status).toBe(204)
        expect((await resume('agentId=agent')).status).toBe(204)

        vi.mocked(resolveRunTarget).mockRejectedValue(new Error('not found'))
        expect((await resume()).status).toBe(204)
    })
})
