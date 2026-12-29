import { FOREMAN_AGENT_ID, mobileApi } from '@rerun/contracts'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'

import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { Database } from '@/app/api/database.types'
import { forgetMachine } from '@/lib/engine/engine-memory'
import { callRoute, contractContext, expectContract } from '@/test/mobile-contract'
import { fakeSupabase, tableResolver, type FakeSupabase } from '@/test/supabase-fake'

type Tables = Database['public']['Tables']
type Row<T extends keyof Tables> = Partial<Tables[T]['Row']>

// What the composer sends and shows: a file for a coworker's folder or for the Chief of Staff, the
// file read back for its preview, and a voice note turned into text. The bytes go to the engine and
// to OpenRouter, which are what is replaced.
const state = vi.hoisted(() => ({ db: null as FakeSupabase | null, ctx: null as WorkspaceContext | null }))

const engine = vi.hoisted(() => ({
    supportsStreamedUploads: vi.fn<typeof import('@/lib/engine/client').supportsStreamedUploads>(),
    uploadFileStream: vi.fn<typeof import('@/lib/engine/client').uploadFileStream>(),
    uploadFile: vi.fn<typeof import('@/lib/engine/client').uploadFile>(),
    fetchRawFile: vi.fn<typeof import('@/lib/engine/client').fetchRawFile>(),
}))

vi.mock('@/app/api/_auth/ownership', async importOriginal => (await import('@/test/mobile-contract')).ownershipMock(state, importOriginal))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => state.db?.client }))
vi.mock('@/supabase/session/getServerSession', async importOriginal => (await import('@/test/mobile-contract')).workspaceSessionMock(state, importOriginal))
vi.mock('@/lib/engine/client', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/engine/client')>()), ...engine }))
// A workspace no organization runs, read from the fake database: its Chief of Staff is open to every member.
vi.unmock('@/lib/workspace/features.server')

type AgentRow = Row<'agents'> & { space?: Pick<Tables['spaces']['Row'], 'visibility'> }

const agents: AgentRow[] = [
    { id: 'agent-scout', name: 'Scout', kind: 'coworker', workspace_id: 7, space_id: 'space-sales', engine_agent_id: 'eng-scout', disabled_at: null, disabled_reason: null, space: { visibility: 'workspace' } },
    { id: 'agent-cos', name: 'Chief of Staff', kind: 'foreman', workspace_id: 7, space_id: null, engine_agent_id: FOREMAN_AGENT_ID, disabled_at: null, disabled_reason: null },
]
const engine_pool: Row<'engine_pool'>[] = [{ id: 'pool-1', engine_host: 'box-001.rerun.internal', engine_api_key: 'key', provider_server_id: 'srv-1', claimed_by_workspace_id: 7 }]
const spaces: Row<'spaces'>[] = [{ id: 'space-sales', workspace_id: 7, visibility: 'workspace' }]

const pdf = new TextEncoder().encode('%PDF-1.7\n1 0 obj << /Type /Catalog >> endobj\n%%EOF')
const voiceNote = new Uint8Array([0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20])

beforeEach(() => {
    forgetMachine(7)
    const db = fakeSupabase(tableResolver({ agents, engine_pool, spaces, space_members: [], workspaces: [{ id: 7, waitlisted_at: null, boxes_archived_at: null }] }))
    state.db = db
    state.ctx = contractContext(db)
    engine.supportsStreamedUploads.mockReset().mockResolvedValue(true)
    engine.uploadFileStream.mockReset().mockImplementation(async (_conn, _base, input) => ({ path: [input.dir, input.name].filter(Boolean).join('/'), bytes: (await new Response(input.body).arrayBuffer()).byteLength }))
    engine.uploadFile.mockReset().mockResolvedValue()
    engine.fetchRawFile.mockReset()
})

describe("a coworker's files", () => {
    it("streams a file into the coworker's folder", async () => {
        const { POST } = await import('@/app/api/files/stream/route')
        const res = await callRoute(POST, mobileApi.uploadAgentFile, { query: { agentId: 'agent-scout', name: 'brief.pdf', size: String(pdf.byteLength), dir: 'uploads' }, body: pdf })
        expect(await expectContract(mobileApi.uploadAgentFile, res)).toEqual({ path: 'uploads/brief.pdf' })
        expect(engine.uploadFileStream).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'key' }), '/agents/eng-scout/files', expect.objectContaining({ name: 'brief.pdf', dir: 'uploads', size: pdf.byteLength }))
    })

    it('carries the file through the older route of an engine that predates streamed uploads', async () => {
        engine.supportsStreamedUploads.mockResolvedValue(false)
        const { POST } = await import('@/app/api/files/stream/route')
        const res = await callRoute(POST, mobileApi.uploadAgentFile, { query: { scope: 'shared', name: 'brief.pdf', size: String(pdf.byteLength) }, body: pdf })
        expect(await expectContract(mobileApi.uploadAgentFile, res)).toEqual({ path: 'brief.pdf' })
        expect(engine.uploadFile).toHaveBeenCalledWith(expect.anything(), '/shared/files', expect.any(File), '')
    })

    it('reads a file back for its preview', async () => {
        engine.fetchRawFile.mockResolvedValue(new Response(pdf, { status: 200, headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(pdf.byteLength), 'Accept-Ranges': 'bytes' } }))
        const { GET } = await import('@/app/api/files/raw/route')
        const res = await callRoute(GET, mobileApi.readAgentFile, { query: { agentId: 'agent-scout', path: 'uploads/brief.pdf' } })
        expect(await expectContract(mobileApi.readAgentFile, res)).toEqual(pdf)
        expect(res.headers.get('content-type')).toBe('application/pdf')
    })
})

describe("the Chief of Staff's files", () => {
    // Older app builds still send a voice note with the conversation it belongs to: it lands in the
    // Chief of Staff's folder on the machine, where the web and the newer builds read it.
    it("keeps an attachment in the Chief of Staff's folder on the machine", async () => {
        const { POST } = await import('@/app/api/foreman/files/stream/route')
        const res = await callRoute(POST, mobileApi.uploadForemanFile, { query: { sessionId: 'fm-general', name: 'note.m4a', size: String(voiceNote.byteLength), dir: 'chat-uploads' }, body: voiceNote })
        expect(await expectContract(mobileApi.uploadForemanFile, res)).toEqual({ path: 'chat-uploads/note.m4a' })
        expect(engine.uploadFileStream).toHaveBeenCalledWith(expect.objectContaining({ apiKey: 'key' }), `/agents/${FOREMAN_AGENT_ID}/files`, expect.objectContaining({ name: 'note.m4a', dir: 'chat-uploads', size: voiceNote.byteLength }))
    })

    it('reads an attachment back', async () => {
        engine.fetchRawFile.mockResolvedValue(new Response(voiceNote, { status: 200, headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': String(voiceNote.byteLength), 'Accept-Ranges': 'bytes' } }))
        const { GET } = await import('@/app/api/foreman/files/raw/route')
        const res = await callRoute(GET, mobileApi.readForemanFile, { query: { sessionId: 'fm-general', path: 'chat-uploads/note.m4a' } })
        expect(await expectContract(mobileApi.readForemanFile, res)).toEqual(voiceNote)
        expect(res.headers.get('content-type')).toBe('audio/mp4')
        expect(engine.fetchRawFile).toHaveBeenCalledWith(expect.anything(), `/agents/${FOREMAN_AGENT_ID}/files`, 'chat-uploads/note.m4a', null)
    })

    it('hands a player the byte range it asks for', async () => {
        engine.fetchRawFile.mockResolvedValue(new Response(voiceNote.slice(4), { status: 206, headers: { 'Content-Range': `bytes 4-11/${voiceNote.byteLength}`, 'Content-Length': '8', 'Accept-Ranges': 'bytes' } }))
        const { GET } = await import('@/app/api/foreman/files/raw/route')
        const res = await callRoute(GET, mobileApi.readForemanFile, { query: { sessionId: 'fm-general', path: 'chat-uploads/note.m4a' }, headers: { range: 'bytes=4-' } })
        expect(res.status).toBe(206)
        expect(new Uint8Array(await res.arrayBuffer())).toEqual(voiceNote.slice(4))
        expect(res.headers.get('content-range')).toBe(`bytes 4-11/${voiceNote.byteLength}`)
        expect(engine.fetchRawFile).toHaveBeenCalledWith(expect.anything(), `/agents/${FOREMAN_AGENT_ID}/files`, 'chat-uploads/note.m4a', 'bytes=4-')
    })

    it('answers 404 for a file the machine does not have', async () => {
        engine.fetchRawFile.mockResolvedValue(new Response('missing', { status: 404 }))
        const { GET } = await import('@/app/api/foreman/files/raw/route')
        const res = await callRoute(GET, mobileApi.readForemanFile, { query: { sessionId: 'fm-general', path: 'chat-uploads/gone.m4a' } })
        expect(res.status).toBe(404)
    })

    it('tells the app the machine is updating when it cannot take the file yet', async () => {
        engine.uploadFileStream.mockRejectedValue(new (await import('@/lib/engine/client')).EngineUploadError(404, 'Not found'))
        const { POST } = await import('@/app/api/foreman/files/stream/route')
        const res = await callRoute(POST, mobileApi.uploadForemanFile, { query: { sessionId: 'fm-general', name: 'note.m4a', size: String(voiceNote.byteLength) }, body: voiceNote })
        expect(res.status).toBe(409)
    })

    it('refuses a session id that is not one', async () => {
        const { GET } = await import('@/app/api/foreman/files/raw/route')
        const res = await callRoute(GET, mobileApi.readForemanFile, { query: { sessionId: '../fm-general', path: 'chat-uploads/note.m4a' } })
        expect(res.status).toBe(400)
        expect(engine.fetchRawFile).not.toHaveBeenCalled()
    })

    it('refuses a path out of the folder before the machine sees it', async () => {
        const { GET } = await import('@/app/api/foreman/files/raw/route')
        for (const path of ['../../etc/passwd', '/etc/passwd', 'chat-uploads/%2e%2e/%2e%2e/x']) {
            const res = await callRoute(GET, mobileApi.readForemanFile, { query: { sessionId: 'fm-general', path } })
            expect(res.status).toBe(400)
        }
        expect(engine.fetchRawFile).not.toHaveBeenCalled()
    })
})

describe('a voice note', () => {
    let openRouter: MockInstance<typeof fetch>

    beforeEach(() => {
        vi.stubEnv('OPENROUTER_API_KEY', 'sk-or-test')
        openRouter = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ text: ' Call Maison Pozzoli back tomorrow. ' }))
    })

    afterEach(() => {
        openRouter.mockRestore()
        vi.unstubAllEnvs()
    })

    it('comes back as its transcript', async () => {
        const { POST } = await import('@/app/api/voice/transcribe/route')
        const res = await callRoute(POST, mobileApi.transcribeVoice, { query: { format: 'm4a' }, body: voiceNote })
        expect(await expectContract(mobileApi.transcribeVoice, res)).toEqual({ text: 'Call Maison Pozzoli back tomorrow.' })
        expect(JSON.parse(String(openRouter.mock.calls[0][1]?.body))).toMatchObject({ input_audio: { format: 'm4a', data: Buffer.from(voiceNote).toString('base64') } })
    })
})
