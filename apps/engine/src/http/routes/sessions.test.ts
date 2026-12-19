import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-sessions-'))
process.env.RERUN_API_KEY = ''

const { describe, expect, it, beforeAll, afterAll, vi } = await import('vitest')
const { mkdir } = await import('node:fs/promises')
const { createServer } = await import('../server.js')
const { agentConfigSchema } = await import('../../agents/types.js')
const { writeAgentConfig } = await import('../../agents/config-write.js')
const { agentDir } = await import('../../config/paths.js')
const { createSession, touchSession } = await import('../../db/repos/sessions.js')
const { appendMessage } = await import('../../db/repos/messages.js')
const { claimSession, registerRunAbort, releaseSession, sessionClaim } = await import('../../runtime/run-control.js')
const { getSession } = await import('../../db/repos/sessions.js')
const { listMessages } = await import('../../db/repos/messages.js')
const { startRun, getRun } = await import('../../db/repos/runs.js')
const { parseForkedFrom } = await import('@rerun/contracts')

const id = 'sessionagent'
const app = createServer()

type Session = { id: string; title: string; source: string; agentId: string }

async function listed(): Promise<Session[]> {
    const res = await app.request(`/agents/${id}/sessions`)
    expect(res.status).toBe(200)
    return ((await res.json()) as { sessions: Session[] }).sessions
}

beforeAll(async () => {
    await mkdir(agentDir(id), { recursive: true })
    await writeAgentConfig(id, agentConfigSchema.parse({ name: 'sessions' }))
})

describe('GET /agents/:id/sessions', () => {
    const titles: Record<string, string> = {}

    beforeAll(async () => {
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(new Date('2026-03-01T10:00:00.000Z'))
        titles.oldest = (await createSession(id, 'oldest chat')).id
        vi.setSystemTime(new Date('2026-03-01T11:00:00.000Z'))
        titles.digest = (await createSession(id, 'schedule: daily-digest', undefined, 'schedule')).id
        vi.setSystemTime(new Date('2026-03-01T12:00:00.000Z'))
        titles.report = (await createSession(id, 'schedule: weekly-report', undefined, 'schedule')).id
        vi.setSystemTime(new Date('2026-03-01T13:00:00.000Z'))
        titles.newest = (await createSession(id, 'newest chat')).id
    })

    afterAll(() => {
        vi.useRealTimers()
    })

    it('lists every session, most recently active first', async () => {
        expect((await listed()).map(s => s.id)).toEqual([titles.newest, titles.report, titles.digest, titles.oldest])
    })

    it('moves a session up when it is touched', async () => {
        vi.setSystemTime(new Date('2026-03-01T14:00:00.000Z'))
        await touchSession(id, titles.oldest)
        expect((await listed())[0].id).toBe(titles.oldest)
    })
})

describe('GET /agents/:id/sessions/:sid', () => {
    it('returns the session', async () => {
        const session = await createSession(id, 'single')
        const res = await app.request(`/agents/${id}/sessions/${session.id}`)
        expect(res.status).toBe(200)
        expect(await res.json()).toMatchObject({ id: session.id, title: 'single', agentId: id, messageCount: 0 })
    })

    it('counts the messages a person sees: an answer of several steps is one', async () => {
        const session = await createSession(id, 'counted')
        await appendMessage(id, session.id, { role: 'user', content: 'pull the report' })
        await appendMessage(id, session.id, { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c1', toolName: 'read', input: {} }] })
        await appendMessage(id, session.id, { role: 'tool', content: [{ type: 'tool-result', toolCallId: 'c1', toolName: 'read', output: { type: 'text', value: 'ok' } }] })
        await appendMessage(id, session.id, { role: 'assistant', content: 'here it is' })
        await appendMessage(id, session.id, { role: 'user', content: 'thanks' })
        await appendMessage(id, session.id, { role: 'user', content: 'and the next one?' })
        const res = await app.request(`/agents/${id}/sessions/${session.id}`)
        expect(((await res.json()) as { messageCount: number }).messageCount).toBe(4)
    })

    it('404s on a session of another agent or none at all', async () => {
        const foreign = await createSession('otheragent', 'not yours')
        expect((await app.request(`/agents/${id}/sessions/${foreign.id}`)).status).toBe(404)
        const res = await app.request(`/agents/${id}/sessions/nope`)
        expect(res.status).toBe(404)
        expect(await res.json()).toEqual({ error: 'session not found' })
    })
})

describe('GET /agents/:id/sessions/:sid/messages', () => {
    it('returns the messages of the session in order', async () => {
        const session = await createSession(id, 'talk')
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(new Date('2026-03-02T10:00:01.000Z'))
        await appendMessage(id, session.id, { role: 'assistant', content: 'second' })
        vi.setSystemTime(new Date('2026-03-02T10:00:00.000Z'))
        await appendMessage(id, session.id, { role: 'user', content: 'first' })
        vi.useRealTimers()
        const res = await app.request(`/agents/${id}/sessions/${session.id}/messages`)
        expect(res.status).toBe(200)
        const { messages } = (await res.json()) as { messages: { role: string; contentJson: string }[] }
        expect(messages.map(m => [m.role, JSON.parse(m.contentJson)])).toEqual([
            ['user', 'first'],
            ['assistant', 'second'],
        ])
    })

    it('404s on a session that belongs to another agent', async () => {
        const foreign = await createSession('otheragent', 'not yours')
        const res = await app.request(`/agents/${id}/sessions/${foreign.id}/messages`)
        expect(res.status).toBe(404)
        expect(await res.json()).toEqual({ error: 'session not found' })
    })

    it('404s on a session that does not exist', async () => {
        expect((await app.request(`/agents/${id}/sessions/nope/messages`)).status).toBe(404)
    })

    it('reads a page of turns, the turns before it, and what follows a message', async () => {
        const session = await createSession(id, 'long talk')
        const rows = []
        for (const text of ['a', 'b', 'c']) {
            rows.push(await appendMessage(id, session.id, { role: 'user', content: text }))
            rows.push(await appendMessage(id, session.id, { role: 'assistant', content: `re ${text}` }))
        }
        type Page = { messages: { id: string }[]; olderCursor: string | null }
        const read = async (query: string) => {
            const res = await app.request(`/agents/${id}/sessions/${session.id}/messages?${query}`)
            return { status: res.status, body: (await res.json()) as Page }
        }

        const last = await read('turns=1')
        expect(last.body.messages.map(m => m.id)).toEqual([rows[4].id, rows[5].id])
        expect(last.body.olderCursor).toBe(rows[4].id)

        const before = await read(`turns=5&before=${last.body.olderCursor}`)
        expect(before.body.messages.map(m => m.id)).toEqual(rows.slice(0, 4).map(r => r.id))
        expect(before.body.olderCursor).toBeNull()

        const from = await read(`from=${rows[2].id}`)
        expect(from.body.messages.map(m => m.id)).toEqual(rows.slice(2).map(r => r.id))

        expect((await read('from=gone')).status).toBe(404)
        expect((await read('turns=0')).status).toBe(400)
    })
})

describe('DELETE /agents/:id/sessions/:sid/messages/:mid', () => {
    async function remove(sid: string, mid: string) {
        return app.request(`/agents/${id}/sessions/${sid}/messages/${mid}`, { method: 'DELETE' })
    }

    it('deletes the message and names what went', async () => {
        const session = await createSession(id, 'delete')
        const ask = await appendMessage(id, session.id, { role: 'user', content: 'typo' })
        const reply = await appendMessage(id, session.id, { role: 'assistant', content: 'answer' })
        const res = await remove(session.id, ask.id)
        expect(res.status).toBe(200)
        expect(await res.json()).toEqual({ deletedIds: [ask.id] })
        const { messages } = (await (await app.request(`/agents/${id}/sessions/${session.id}/messages`)).json()) as { messages: { id: string }[] }
        expect(messages.map(m => m.id)).toEqual([reply.id])
    })

    it('refuses while a run holds the conversation, and leaves the session free after', async () => {
        const session = await createSession(id, 'busy')
        const ask = await appendMessage(id, session.id, { role: 'user', content: 'hello' })
        expect(claimSession(session.id, 'run-busy')).toBeNull()
        const busy = await remove(session.id, ask.id)
        expect(busy.status).toBe(409)
        expect(await busy.json()).toMatchObject({ code: 'run_in_flight' })
        releaseSession('run-busy')
        expect((await remove(session.id, ask.id)).status).toBe(200)
        expect(claimSession(session.id, 'run-after')).toBeNull()
        releaseSession('run-after')
    })

    it('404s on an unknown message or a session of another agent', async () => {
        const session = await createSession(id, 'missing')
        expect((await remove(session.id, 'nope')).status).toBe(404)
        const foreign = await createSession('otheragent', 'not yours')
        const theirs = await appendMessage('otheragent', foreign.id, { role: 'user', content: 'mine' })
        expect((await remove(foreign.id, theirs.id)).status).toBe(404)
    })
})

describe('PUT /agents/:id/sessions/:sid/messages/:mid/reactions', () => {
    type Read = { messages: { id: string; reactions?: { emoji: string; memberIds: string[] }[] }[] }

    async function react(sid: string, mid: string, body: unknown) {
        return app.request(`/agents/${id}/sessions/${sid}/messages/${mid}/reactions`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    }

    async function read(sid: string, query = ''): Promise<Read> {
        return (await (await app.request(`/agents/${id}/sessions/${sid}/messages${query}`)).json()) as Read
    }

    it('sets and takes back members’ emojis, and the conversation reads who reacted with what', async () => {
        const session = await createSession(id, 'reactions')
        await appendMessage(id, session.id, { role: 'user', content: 'three agencies please' })
        const reply = await appendMessage(id, session.id, { role: 'assistant', content: 'Atelier Nord, Studio Brume and Kollectif.' })
        expect(await (await react(session.id, reply.id, { memberId: 'ana', emoji: '👍', reacted: true })).json()).toEqual({ reactions: [{ emoji: '👍', memberIds: ['ana'] }] })
        await react(session.id, reply.id, { memberId: 'ben', emoji: '👍', reacted: true })
        await react(session.id, reply.id, { memberId: 'ben', emoji: '🔥', reacted: true })
        await react(session.id, reply.id, { memberId: 'ben', emoji: '🔥', reacted: true })
        const whole = await read(session.id)
        expect(whole.messages[0].reactions).toBeUndefined()
        expect(whole.messages[1].reactions).toEqual([
            { emoji: '👍', memberIds: ['ana', 'ben'] },
            { emoji: '🔥', memberIds: ['ben'] },
        ])
        expect((await read(session.id, '?turns=4')).messages[1].reactions).toHaveLength(2)
        const back = await react(session.id, reply.id, { memberId: 'ana', emoji: '👍', reacted: false })
        expect(await back.json()).toEqual({ reactions: [{ emoji: '👍', memberIds: ['ben'] }, { emoji: '🔥', memberIds: ['ben'] }] })
    })

    it('hands every reaction of the conversation with a page, those of the messages before it included', async () => {
        const session = await createSession(id, 'reactions above the page')
        await appendMessage(id, session.id, { role: 'user', content: 'first' })
        const earlier = await appendMessage(id, session.id, { role: 'assistant', content: 'first answer' })
        const later = await appendMessage(id, session.id, { role: 'user', content: 'second' })
        await react(session.id, earlier.id, { memberId: 'ana', emoji: '🇫🇷', reacted: true })
        const page = (await (await app.request(`/agents/${id}/sessions/${session.id}/messages?from=${later.id}`)).json()) as Read & { reactions?: Record<string, unknown> }
        expect(page.messages.map(message => message.id)).toEqual([later.id])
        expect(page.reactions).toEqual({ [earlier.id]: [{ emoji: '🇫🇷', memberIds: ['ana'] }] })
        expect('reactions' in (await read(session.id))).toBe(false)
    })

    it('refuses text for an emoji, and 404s on a message of another conversation', async () => {
        const session = await createSession(id, 'reactions refused')
        const ask = await appendMessage(id, session.id, { role: 'user', content: 'hello' })
        expect((await react(session.id, ask.id, { memberId: 'ana', emoji: 'lol', reacted: true })).status).toBe(400)
        const other = await createSession(id, 'elsewhere')
        expect((await react(other.id, ask.id, { memberId: 'ana', emoji: '👍', reacted: true })).status).toBe(404)
    })

    it('lets the reactions go with their message, and with their conversation', async () => {
        const session = await createSession(id, 'reactions gone')
        const ask = await appendMessage(id, session.id, { role: 'user', content: 'hello' })
        const reply = await appendMessage(id, session.id, { role: 'assistant', content: 'hi' })
        await react(session.id, ask.id, { memberId: 'ana', emoji: '🎉', reacted: true })
        await react(session.id, reply.id, { memberId: 'ana', emoji: '❤️', reacted: true })
        await app.request(`/agents/${id}/sessions/${session.id}/messages/${reply.id}`, { method: 'DELETE' })
        const again = await appendMessage(id, session.id, { role: 'assistant', content: 'hi again' })
        expect((await read(session.id)).messages.map(message => message.reactions?.map(reaction => reaction.emoji) ?? [])).toEqual([['🎉'], []])
        expect(again.id).not.toBe(reply.id)
        await app.request(`/agents/${id}/sessions/${session.id}`, { method: 'DELETE' })
        const { messageReactions } = await import('../../db/repos/reactions.js')
        expect(await messageReactions(id, ask.id)).toEqual([])
    })
})

describe('POST /agents/:id/sessions/:sid/messages/:mid/fork', () => {
    type Row = { id: string; role: string; contentJson: string; authorId: string | null }
    const origin = { thread: 'hub-thread-1', title: 'Weekly agency follow-up' }

    async function fork(sid: string, mid: string, body: unknown = origin) {
        return app.request(`/agents/${id}/sessions/${sid}/messages/${mid}/fork`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
    }

    async function rowsOf(sid: string): Promise<Row[]> {
        return ((await (await app.request(`/agents/${id}/sessions/${sid}/messages`)).json()) as { messages: Row[] }).messages
    }

    it('opens a new conversation on where it came from, then the reply copied without its tool calls', async () => {
        const session = await createSession(id, 'fork source')
        await appendMessage(id, session.id, { role: 'user', content: 'who answered?' })
        const reply = await appendMessage(id, session.id, {
            role: 'assistant',
            content: [
                { type: 'text', text: 'Three agencies answered: **Atelier Nord** wants a call.' },
                { type: 'tool-call', toolCallId: 'c1', toolName: 'read_mail', input: {} },
            ],
        })
        const res = await fork(session.id, reply.id)
        expect(res.status).toBe(201)
        const forked = (await res.json()) as { sessionId: string; text: string }
        expect(forked.text).toBe('Three agencies answered: **Atelier Nord** wants a call.')
        const rows = await rowsOf(forked.sessionId)
        expect(rows.map(row => row.role)).toEqual(['user', 'assistant'])
        expect(parseForkedFrom(JSON.parse(rows[0].contentJson)[0].text)).toEqual({ sessionId: origin.thread, title: origin.title })
        expect(JSON.parse(rows[1].contentJson)).toEqual([{ type: 'text', text: forked.text }])
        expect((await rowsOf(session.id)).length).toBe(2)
    })

    it('keeps the author of a question it copies', async () => {
        const session = await createSession(id, 'fork question')
        const ask = await appendMessage(id, session.id, { role: 'user', content: 'Draft the rates' }, { id: 'member-1', name: 'Ada' })
        const forked = (await (await fork(session.id, ask.id)).json()) as { sessionId: string }
        const [, copy] = await rowsOf(forked.sessionId)
        expect(copy.role).toBe('user')
        expect(copy.authorId).toBe('member-1')
        expect(JSON.parse(copy.contentJson)).toEqual([{ type: 'text', text: 'Draft the rates' }])
    })

    it('404s on a message with nothing to carry or of another conversation, 400s without its origin', async () => {
        const session = await createSession(id, 'fork empty')
        const call = await appendMessage(id, session.id, { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 'c2', toolName: 'read_mail', input: {} }] })
        expect((await fork(session.id, call.id)).status).toBe(404)
        const other = await createSession(id, 'fork other')
        expect((await fork(other.id, call.id)).status).toBe(404)
        expect((await fork(session.id, call.id, { title: 'no thread' })).status).toBe(400)
    })
})

describe('PATCH /agents/:id/sessions/:sid', () => {
    const patch = (sid: string, body: unknown) => app.request(`/agents/${id}/sessions/${sid}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

    it('archives a conversation and restores it', async () => {
        const session = await createSession(id, 'to archive')
        const archived = await patch(session.id, { archived: true })
        expect(archived.status).toBe(200)
        expect(await archived.json()).toMatchObject({ id: session.id, status: 'archived' })
        expect((await getSession(id, session.id))?.status).toBe('archived')

        expect(await (await patch(session.id, { archived: false })).json()).toMatchObject({ status: 'open' })
    })

    it('stops the run in flight before archiving', async () => {
        const session = await createSession(id, 'working')
        const run = await startRun(id, session.id)
        const controller = registerRunAbort(run.id, id)
        claimSession(session.id, run.id)
        expect((await patch(session.id, { archived: true })).status).toBe(200)
        expect(controller.signal.aborted).toBe(true)
        expect(sessionClaim(session.id)).toBeNull()
    })

    it('404s on a session of another agent', async () => {
        const foreign = await createSession('otheragent', 'not yours')
        expect((await patch(foreign.id, { archived: true })).status).toBe(404)
        expect((await getSession('otheragent', foreign.id))?.status).toBe('open')
    })
})

describe('DELETE /agents/:id/sessions/:sid', () => {
    const remove = (sid: string) => app.request(`/agents/${id}/sessions/${sid}`, { method: 'DELETE' })

    it('deletes the conversation and its messages, and keeps its runs for the usage', async () => {
        const session = await createSession(id, 'to delete')
        await appendMessage(id, session.id, { role: 'user', content: 'hello' })
        const run = await startRun(id, session.id)
        expect((await remove(session.id)).status).toBe(204)
        expect(await getSession(id, session.id)).toBeUndefined()
        expect(await listMessages(id, session.id)).toEqual([])
        expect(await getRun(id, run.id)).toBeDefined()
        expect((await remove(session.id)).status).toBe(404)
    })

    it('stops the run in flight first', async () => {
        const session = await createSession(id, 'busy')
        const run = await startRun(id, session.id)
        const controller = registerRunAbort(run.id, id)
        claimSession(session.id, run.id)
        expect((await remove(session.id)).status).toBe(204)
        expect(controller.signal.aborted).toBe(true)
        expect(sessionClaim(session.id)).toBeNull()
        releaseSession(run.id)
    })
})
