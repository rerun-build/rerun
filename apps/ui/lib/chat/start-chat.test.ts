import { buildThreadNoteMessage, serializeApprovalDecisions } from '@rerun/contracts'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ chat: vi.fn(), getSessionMessages: vi.fn(), recordAudit: vi.fn(async () => {}), emitReplyWebhook: vi.fn(async () => {}), auditSourceOfRequest: vi.fn(async () => 'mobile'), selectMaybeSingle: vi.fn<(...query: unknown[]) => Promise<{ data: { kind: string } | null; error: null }>>(async () => ({ data: null, error: null })) }))
vi.mock('@/supabase/serviceRole', () => ({ createServiceRoleClient: () => ({}) }))
vi.mock('@/supabase/supabase-helpers', () => ({ selectMaybeSingle: mocks.selectMaybeSingle }))
vi.mock('@/lib/engine/client', () => ({ chat: mocks.chat, getSessionMessages: mocks.getSessionMessages }))
vi.mock('@/lib/brand/connection', () => ({ offersTeamRequests: vi.fn(async () => false) }))
vi.mock('@/lib/webhooks/hub-events', () => ({ emitReplyWebhook: mocks.emitReplyWebhook }))
vi.mock('@/app/api/_services/audit.service', () => ({ recordAudit: mocks.recordAudit, auditSourceOfRequest: mocks.auditSourceOfRequest }))

const { startChat } = await import('./start-chat')

const conn = { baseUrl: 'http://engine', apiKey: null, workspaceId: 7 }
const decisions = serializeApprovalDecisions([
    { action: 'Send the November invoice to Northwind', decision: 'approved' },
    { action: 'Delete 312 rows from Leads', decision: 'declined' },
])

beforeEach(() => {
    vi.clearAllMocks()
    mocks.chat.mockResolvedValue(new Response('ok'))
})

describe('an answer to a card', () => {
    it('keeps one line per action, approved or denied, signed by the member', async () => {
        await startChat(conn, 'eng-nova', { message: decisions, author: { id: 'u1' } }, null)
        expect(mocks.recordAudit).toHaveBeenCalledTimes(2)
        expect(mocks.recordAudit).toHaveBeenCalledWith(7, { kind: 'member', userId: 'u1' }, { action: 'actionApproved', target: 'Send the November invoice to Northwind', about: { engineAgentId: 'eng-nova' } })
        expect(mocks.recordAudit).toHaveBeenCalledWith(7, { kind: 'member', userId: 'u1' }, { action: 'actionDenied', target: 'Delete 312 rows from Leads', about: { engineAgentId: 'eng-nova' } })
    })

    it('signs one sent through the API, with no author, by whoever the key acts for', async () => {
        const by = { kind: 'apiKey', keyId: 'k1', name: 'Zapier' } as const
        await startChat(conn, 'eng-nova', { message: decisions, source: 'api' }, null, { auditBy: by })
        expect(mocks.recordAudit).toHaveBeenCalledWith(7, by, expect.objectContaining({ action: 'actionApproved' }))
    })

    it('writes nothing for an ordinary message, nor for one the engine refused', async () => {
        await startChat(conn, 'eng-nova', { message: 'Thanks!', author: { id: 'u1' } }, null)
        mocks.chat.mockResolvedValue(new Response('busy', { status: 500 }))
        await startChat(conn, 'eng-nova', { message: decisions, author: { id: 'u1' } }, null)
        expect(mocks.recordAudit).not.toHaveBeenCalled()
    })
})

describe('the webhook of an answer (RER-1775)', () => {
    it("names the card whose button sent it, and where it was pressed", async () => {
        await startChat(conn, 'eng-nova', { message: decisions, sessionId: 'eng-session', author: { id: 'u1' } }, null, { answering: 'call-1' })
        expect(mocks.emitReplyWebhook).toHaveBeenCalledWith(expect.objectContaining({ engineSessionId: 'eng-session', requestId: 'call-1', source: 'mobile' }))
    })

    it('reads a text no card named as typed in the chat', async () => {
        await startChat(conn, 'eng-nova', { message: decisions, sessionId: 'eng-session', author: { id: 'u1' } }, null)
        expect(mocks.emitReplyWebhook).toHaveBeenCalledWith(expect.objectContaining({ requestId: null, source: 'chat' }))
        expect(mocks.auditSourceOfRequest).not.toHaveBeenCalled()
    })
})

describe('a queued message', () => {
    it('stops retrying once the client that sent it is gone (RER-1768)', async () => {
        const client = new AbortController()
        mocks.chat.mockImplementation(async () => {
            client.abort()
            return Response.json({ code: 'run_in_flight' }, { status: 409 })
        })
        const res = await startChat(conn, 'eng-nova', { message: 'Also fix the thumbnails', author: { id: 'u1' } }, [0, 0, 0], { signal: client.signal })
        expect(res.status).toBe(409)
        expect(mocks.chat).toHaveBeenCalledTimes(1)
    })

    it('keeps retrying while that client still waits', async () => {
        mocks.chat.mockResolvedValueOnce(Response.json({ code: 'run_in_flight' }, { status: 409 })).mockResolvedValueOnce(new Response('ok'))
        const res = await startChat(conn, 'eng-nova', { message: 'Also fix the thumbnails', author: { id: 'u1' } }, [0, 0, 0], { signal: new AbortController().signal })
        expect(res.ok).toBe(true)
        expect(mocks.chat).toHaveBeenCalledTimes(2)
    })
})

// RER-1645: a coworker called from a General opens a thread of its own each time.
describe('a message in a General', () => {
    it('tells the engine it is one, and only there', async () => {
        mocks.selectMaybeSingle.mockResolvedValueOnce({ data: { kind: 'general' }, error: null })
        await startChat(conn, 'eng-nova', { sessionId: 'engine-general', message: 'Ask Sam for the quotes', author: { id: 'u1' } }, null)
        expect(mocks.chat.mock.calls[0][2]).toMatchObject({ general: true })
        expect(mocks.selectMaybeSingle.mock.calls[0][3]).toEqual({ engine_session_id: 'engine-general' })

        mocks.selectMaybeSingle.mockResolvedValueOnce({ data: { kind: 'thread' }, error: null })
        await startChat(conn, 'eng-nova', { sessionId: 'engine-thread', message: 'Ask Sam for the quotes', author: { id: 'u1' } }, null)
        expect(mocks.chat.mock.calls[1][2]).not.toHaveProperty('general')
    })
})

describe('a note posted from another conversation', () => {
    const note = buildThreadNoteMessage({ fromSessionId: 'eng-origin', text: 'This offer is withdrawn.' })
    const typed = { message: note, sessionId: 'eng-old', author: { id: 'u1' } }

    it('goes through when the coworker posts it', async () => {
        expect((await startChat(conn, 'eng-nova', typed, null, { threadNote: true })).ok).toBe(true)
    })

    it('is refused when a person types one, so nobody writes in the name of the coworker', async () => {
        mocks.getSessionMessages.mockResolvedValue([{ id: '1', role: 'user', contentJson: JSON.stringify('Hello'), createdAt: '2027-01-02T09:00:00Z' }])
        expect((await startChat(conn, 'eng-nova', typed, null)).status).toBe(400)
        expect((await startChat(conn, 'eng-nova', { ...typed, sessionId: undefined }, null)).status).toBe(400)
        expect(mocks.chat).not.toHaveBeenCalled()
    })

    it('is sent again when the answer to it is asked again', async () => {
        mocks.getSessionMessages.mockResolvedValue([{ id: '1', role: 'user', contentJson: JSON.stringify(note), createdAt: '2027-01-02T09:00:00Z' }])
        expect((await startChat(conn, 'eng-nova', typed, null)).ok).toBe(true)
    })
})
