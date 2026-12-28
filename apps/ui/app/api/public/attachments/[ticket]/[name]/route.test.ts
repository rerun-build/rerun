import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getWorkspaceConnection } from '@/app/api/_services/workspace-engine.service'
import { mintAttachmentTicket } from '@/lib/apps/attachments'
import { fetchRawFile } from '@/lib/engine/client'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'
import { GET, HEAD } from './route'

vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: vi.fn(() => ({})) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: vi.fn() }))
vi.mock('@/app/api/_services/workspace-engine.service', () => ({ getWorkspaceConnection: vi.fn() }))
vi.mock('@/lib/engine/client', () => ({ fetchRawFile: vi.fn() }))

const conn = { baseUrl: 'https://engine.test', apiKey: 'k' }
const file = { c: 'conn-1', f: { b: '/shared/files', p: 'quotes/q4.pdf' }, t: 'application/pdf' }

function call(handler: typeof GET, ticket: Record<string, unknown>): Promise<Response> {
    const token = mintAttachmentTicket({ exp: Date.now() + 60_000, ...ticket } as Parameters<typeof mintAttachmentTicket>[0], 'secret')
    return handler(new Request(`https://app.rerun.build/api/public/attachments/${token}/q4.pdf`), { params: Promise.resolve({ ticket: token, name: 'q4.pdf' }) })
}

describe('a file of the workspace lent through the public link', () => {
    beforeEach(() => {
        vi.stubEnv('APP_ATTACHMENT_URL_SECRET', 'secret')
        vi.mocked(selectMaybeSingle).mockResolvedValue({ data: { provider_account_id: 'acc', status: 'connected', workspace_id: 42 }, error: null } as never)
        vi.mocked(getWorkspaceConnection).mockResolvedValue(conn)
        vi.mocked(fetchRawFile).mockReset()
    })

    afterEach(() => vi.unstubAllEnvs())

    it('streams the file from the workspace machine', async () => {
        vi.mocked(fetchRawFile).mockResolvedValue(new Response('%PDF', { headers: { 'Content-Type': 'application/pdf', 'Content-Length': '4' } }))
        const res = await call(GET, file)
        expect(res.status).toBe(200)
        expect(await res.text()).toBe('%PDF')
        expect(res.headers.get('Content-Type')).toBe('application/pdf')
        expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow')
        expect(getWorkspaceConnection).toHaveBeenCalledWith(42)
        expect(fetchRawFile).toHaveBeenCalledWith(conn, '/shared/files', 'quotes/q4.pdf')
    })

    it('downloads a file whose type names more than one', async () => {
        vi.mocked(fetchRawFile).mockResolvedValue(new Response('<script>document.title = "x"</script>', { headers: { 'Content-Type': 'image/png, text/html' } }))
        const res = await call(GET, file)
        expect(res.headers.get('Content-Type')).toBe('application/octet-stream')
        expect(res.headers.get('Content-Disposition')).toBe("attachment; filename*=UTF-8''q4.pdf")
        expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
        expect(res.headers.get('Content-Security-Policy')).toContain('sandbox')
    })

    it('answers a probe from the ticket alone', async () => {
        const res = await call(HEAD, file)
        expect(res.status).toBe(200)
        expect(res.headers.get('Content-Type')).toBe('application/pdf')
        expect(fetchRawFile).not.toHaveBeenCalled()
    })

    it('says when the file is gone, the account disconnected or the link expired', async () => {
        vi.mocked(fetchRawFile).mockResolvedValue(new Response('', { status: 404 }))
        expect((await call(GET, file)).status).toBe(404)

        vi.mocked(selectMaybeSingle).mockResolvedValue({ data: { provider_account_id: 'acc', status: 'deleted', workspace_id: 42 }, error: null } as never)
        expect((await call(GET, file)).status).toBe(410)

        expect((await call(GET, { ...file, exp: Date.now() - 1 })).status).toBe(410)
    })

    it('fails softly when the machine does', async () => {
        vi.mocked(fetchRawFile).mockResolvedValue(new Response('', { status: 503 }))
        expect((await call(GET, file)).status).toBe(502)
    })
})
