import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { requirePermission } from '@/app/api/_auth/permissions'
import { requireWorkspaceConnection } from '@/app/api/_auth/workspace-target'
import * as engine from '@/lib/engine/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from './route'

vi.mock('@/app/api/_services/chat.service', () => ({ resolveAgentTarget: vi.fn() }))
vi.mock('@/app/api/_auth/permissions', () => ({ requirePermission: vi.fn() }))
vi.mock('@/app/api/_auth/workspace-target', () => ({ requireWorkspaceConnection: vi.fn() }))
vi.mock('@/lib/engine/client', () => ({
    exportDbTable: vi.fn(),
    SPACE_DATA_BASE: '/shared/data',
    agentDataBase: (agentId: string) => `/agents/${agentId}/data`,
}))

const conn = { baseUrl: 'https://engine.test', apiKey: 'k' }
const AGENT = '00000000-0000-4000-8000-000000000001'

function exportOf(query: string) {
    return GET(new Request(`https://rerun.test/api/data/export?${query}`))
}

function expectDownload(response: Response, contentType: string, filename: string) {
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe(contentType)
    expect(response.headers.get('Content-Disposition')).toBe(`attachment; filename*=UTF-8''${filename}`)
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(response.headers.get('Content-Security-Policy')).toContain('sandbox')
}

describe('GET /api/data/export', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(requireWorkspaceConnection).mockResolvedValue(conn)
        vi.mocked(resolveAgentTarget).mockResolvedValue({ engineAgentId: 'engine-agent', conn } as Awaited<ReturnType<typeof resolveAgentTarget>>)
    })

    it('downloads a shared table as the csv the engine wrote', async () => {
        const csv = 'name,email\nAda,ada@example.com'
        vi.mocked(engine.exportDbTable).mockResolvedValue(new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="leads.csv"' } }))

        const response = await exportOf('scope=shared&table=leads&format=csv')

        expectDownload(response, 'text/csv; charset=utf-8', 'leads.csv')
        expect(await response.text()).toBe(csv)
        expect(requirePermission).toHaveBeenCalledWith('brain.read')
        expect(engine.exportDbTable).toHaveBeenCalledWith(conn, '/shared/data', 'leads', { format: 'csv', sort: undefined, dir: undefined, q: undefined, where: undefined })
    })

    it("downloads a coworker's table as json, with its sort and search", async () => {
        const json = '[{"name":"Ada"}]'
        vi.mocked(engine.exportDbTable).mockResolvedValue(new Response(json, { headers: { 'Content-Type': 'application/json; charset=utf-8' } }))

        const response = await exportOf(`agentId=${AGENT}&table=leads&format=json&sort=name&dir=desc&q=ada`)

        expectDownload(response, 'application/json', 'leads.json')
        expect(await response.text()).toBe(json)
        expect(engine.exportDbTable).toHaveBeenCalledWith(conn, '/agents/engine-agent/data', 'leads', { format: 'json', sort: 'name', dir: 'desc', q: 'ada', where: undefined })
    })

    it.each([
        ['csv', 'scope=shared&table=leads&format=csv', 'text/csv; charset=utf-8', 'leads.csv'],
        ['json', 'scope=shared&table=leads&format=json', 'application/json', 'leads.json'],
        ['a coworker table', `agentId=${AGENT}&table=leads&format=csv`, 'text/csv; charset=utf-8', 'leads.csv'],
    ])('decides the type of the download from the format asked, whatever the engine answers (%s)', async (_label, query, contentType, filename) => {
        vi.mocked(engine.exportDbTable).mockResolvedValue(new Response('<script>document.title = "x"</script>', { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Disposition': 'inline' } }))

        expectDownload(await exportOf(query), contentType, filename)
    })

    it('escapes the table name in the file name', async () => {
        vi.mocked(engine.exportDbTable).mockResolvedValue(new Response('a', { headers: { 'Content-Type': 'text/csv' } }))

        const response = await exportOf(`scope=shared&table=${encodeURIComponent('my "leads"')}&format=csv`)

        expect(response.headers.get('Content-Disposition')).toBe(`attachment; filename*=UTF-8''${encodeURIComponent('my "leads".csv')}`)
    })

    it('answers 404 for a table the engine does not have, and 502 for any other refusal', async () => {
        vi.mocked(engine.exportDbTable).mockResolvedValueOnce(new Response(null, { status: 404 }))
        expect((await exportOf('scope=shared&table=gone&format=csv')).status).toBe(404)

        vi.mocked(engine.exportDbTable).mockResolvedValueOnce(new Response('boom', { status: 500 }))
        expect((await exportOf('scope=shared&table=leads&format=csv')).status).toBe(502)
    })

    it('refuses a request without a table or a scope', async () => {
        expect((await exportOf('format=csv&table=leads')).status).toBe(400)
        expect((await exportOf('scope=shared&format=csv')).status).toBe(400)
        expect((await exportOf('scope=shared&table=leads&format=csv&where=not-json')).status).toBe(500)
        expect(engine.exportDbTable).not.toHaveBeenCalled()
    })
})
