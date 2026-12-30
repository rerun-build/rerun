import { AuthorizationError, UnauthenticatedError } from '@/app/api/_auth/errors'
import { resolveRunTarget } from '@/app/api/_services/chat.service'
import { requirePermission } from '@/app/api/_auth/permissions'
import { requireWorkspaceConnection } from '@/app/api/_auth/workspace-target'
import * as engine from '@/lib/engine/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { GET } from './route'

vi.mock('@/app/api/_services/chat.service', () => ({ resolveRunTarget: vi.fn() }))
vi.mock('@/app/api/_auth/permissions', () => ({ requirePermission: vi.fn() }))
vi.mock('@/app/api/_auth/workspace-target', () => ({ requireWorkspaceConnection: vi.fn() }))
vi.mock('@/lib/engine/client', () => ({ fetchFolderZip: vi.fn(), supportsFolderZip: vi.fn() }))

const conn = { baseUrl: 'https://engine.test', apiKey: null }

function zipped(bytes: Uint8Array<ArrayBuffer>): Response {
    return new Response(bytes, { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': "attachment; filename*=UTF-8''export.zip" } })
}

describe('GET /api/files/zip', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(resolveRunTarget).mockResolvedValue({ engineAgentId: 'engine-agent', conn })
        vi.mocked(engine.supportsFolderZip).mockResolvedValue(true)
    })

    it("streams a coworker's folder as the engine zips it, attached under the folder name", async () => {
        const bytes = new Uint8Array([0x50, 0x4b, 3, 4])
        vi.mocked(engine.fetchFolderZip).mockResolvedValue(zipped(bytes))

        const response = await GET(new Request('https://rerun.test/api/files/zip?agentId=agent&path=export'))

        expect(response.status).toBe(200)
        expect(response.headers.get('Content-Type')).toBe('application/zip')
        expect(response.headers.get('Content-Disposition')).toBe("attachment; filename*=UTF-8''export.zip")
        expect(response.headers.get('Cache-Control')).toBe('private, no-store')
        expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes)
        expect(engine.fetchFolderZip).toHaveBeenCalledWith(conn, '/agents/engine-agent/files', 'export', expect.any(AbortSignal))
    })

    it('zips a folder of the shared space off the session alone', async () => {
        vi.mocked(requireWorkspaceConnection).mockResolvedValue({ baseUrl: 'https://engine.test', apiKey: 'k' })
        vi.mocked(engine.fetchFolderZip).mockResolvedValue(zipped(new Uint8Array([1])))

        const response = await GET(new Request('https://rerun.test/api/files/zip?scope=shared&path=handoff'))

        expect(response.status).toBe(200)
        expect(resolveRunTarget).not.toHaveBeenCalled()
        expect(requirePermission).toHaveBeenCalledWith('brain.read')
        expect(engine.fetchFolderZip).toHaveBeenCalledWith({ baseUrl: 'https://engine.test', apiKey: 'k' }, '/shared/files', 'handoff', expect.any(AbortSignal))
    })

    it.each([
        ['export', 'export.zip'],
        ['reports/2026 Q4', '2026%20Q4.zip'],
        ['.', 'files.zip'],
    ])('names the download after the folder %s, whatever the engine answers', async (path, filename) => {
        vi.mocked(engine.fetchFolderZip).mockResolvedValue(new Response(new Uint8Array([1]), { headers: { 'Content-Type': 'text/html', 'Content-Disposition': 'inline' } }))

        const response = await GET(new Request(`https://rerun.test/api/files/zip?agentId=agent&path=${encodeURIComponent(path)}`))

        expect(response.headers.get('Content-Type')).toBe('application/zip')
        expect(response.headers.get('Content-Disposition')).toBe(`attachment; filename*=UTF-8''${filename}`)
        expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
        expect(response.headers.get('Cache-Control')).toBe('private, no-store')
    })

    it('says the machine needs an update rather than calling a route it does not have', async () => {
        vi.mocked(engine.supportsFolderZip).mockResolvedValue(false)

        const response = await GET(new Request('https://rerun.test/api/files/zip?agentId=agent&path=export'))

        expect(response.status).toBe(409)
        expect(((await response.json()) as { error: string }).error).toContain('needs an update')
        expect(engine.fetchFolderZip).not.toHaveBeenCalled()
    })

    it("relays the engine's refusal of a folder too large for one ZIP, with its words", async () => {
        vi.mocked(engine.fetchFolderZip).mockResolvedValue(Response.json({ error: 'This folder is too large for one ZIP (more than 4 GB).' }, { status: 413 }))

        const response = await GET(new Request('https://rerun.test/api/files/zip?agentId=agent&path=export'))

        expect(response.status).toBe(413)
        expect(await response.json()).toEqual({ error: 'This folder is too large for one ZIP (more than 4 GB).' })
    })

    it("answers 401 without a session and 404 for another workspace's coworker", async () => {
        vi.mocked(resolveRunTarget).mockRejectedValueOnce(new UnauthenticatedError())
        expect((await GET(new Request('https://rerun.test/api/files/zip?agentId=agent&path=export'))).status).toBe(401)

        vi.mocked(resolveRunTarget).mockRejectedValueOnce(new AuthorizationError())
        expect((await GET(new Request('https://rerun.test/api/files/zip?agentId=agent&path=export'))).status).toBe(404)
        expect(engine.fetchFolderZip).not.toHaveBeenCalled()
    })

    it('asks for a path and a folder to read', async () => {
        expect((await GET(new Request('https://rerun.test/api/files/zip?agentId=agent'))).status).toBe(400)
        expect((await GET(new Request('https://rerun.test/api/files/zip?path=export'))).status).toBe(400)
    })
})
