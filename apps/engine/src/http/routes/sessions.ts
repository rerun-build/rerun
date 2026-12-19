import { isReactionEmoji, MESSAGE_NOT_FOUND, MESSAGE_PAGE_MAX_TURNS, MESSAGE_PAGE_TURNS } from '@rerun/contracts'
import { Hono } from 'hono'
import { z } from 'zod'
import { deleteSession, getSession, listSessions, sessionBelongsToAgent, setSessionArchived } from '../../db/repos/sessions.js'
import { countSessionMessages, deleteConversationMessage, forkConversationMessage, listMessages, listMessagesFrom, listMessageTurns, sessionHoldsMessage } from '../../db/repos/messages.js'
import { messageReactions, sessionReactions, setReaction, withReactions } from '../../db/repos/reactions.js'
import { forgetCliThread } from '../../agents/cli-threads.js'
import { newId } from '../../lib/ids.js'
import { abortRun, claimSession, releaseSession, sessionClaim } from '../../runtime/run-control.js'
import { runHeldTrigger } from '../../runtime/held-trigger.js'

export const sessionRoutes = new Hono()

sessionRoutes.get('/', async c => {
    const agentId = c.req.param('id')!
    return c.json({ sessions: await listSessions(agentId) })
})

sessionRoutes.get('/:sid', async c => {
    const agentId = c.req.param('id')!
    const session = await getSession(agentId, c.req.param('sid'))
    if (!session || session.agentId !== agentId) return c.json({ error: 'session not found' }, 404)
    return c.json({ ...session, messageCount: await countSessionMessages(agentId, session.id) })
})

const messagePageSchema = z.object({
    turns: z.coerce.number().int().min(1).max(MESSAGE_PAGE_MAX_TURNS).optional(),
    before: z.string().min(1).optional(),
    from: z.string().min(1).optional(),
})

// Without a query, the whole conversation, as every hub before paging reads it. `turns` (and
// `before`) reads a page of turns backwards, `from` what follows a message already on screen.
sessionRoutes.get('/:sid/messages', async c => {
    const agentId = c.req.param('id')!
    const sid = c.req.param('sid')
    if (!(await sessionBelongsToAgent(sid, agentId))) return c.json({ error: 'session not found' }, 404)
    const query = messagePageSchema.safeParse(c.req.query())
    if (!query.success) return c.json({ error: 'invalid page' }, 400)
    const { turns, before, from } = query.data
    if (turns === undefined && before === undefined && from === undefined) {
        const [rows, reactions] = await Promise.all([listMessages(agentId, sid), sessionReactions(agentId, sid)])
        return c.json({ messages: withReactions(rows, reactions) })
    }
    const page = from ? await listMessagesFrom(agentId, sid, from) : await listMessageTurns(agentId, sid, turns ?? MESSAGE_PAGE_TURNS, before)
    if (!page) return c.json({ error: 'message not found', code: MESSAGE_NOT_FOUND }, 404)
    // A page carries every reaction of the conversation: the messages a chat already holds above it get
    // theirs again, set or taken back since.
    const reactions = await sessionReactions(agentId, sid)
    return c.json({ ...page, messages: withReactions(page.messages, reactions), reactions: Object.fromEntries(reactions) })
})

// The message the screening held, run as its trigger would have run it, on the person's word.
sessionRoutes.post('/:sid/held/run', async c => {
    const agentId = c.req.param('id')!
    const sid = c.req.param('sid')
    if (!(await sessionBelongsToAgent(sid, agentId))) return c.json({ error: 'session not found' }, 404)
    if (sessionClaim(sid)) return c.json({ error: 'a run is already in flight on this session', code: 'run_in_flight' }, 409)
    return c.json(await runHeldTrigger(agentId, sid), 202)
})

sessionRoutes.delete('/:sid/messages/:mid', async c => {
    const agentId = c.req.param('id')!
    const sid = c.req.param('sid')
    if (!(await sessionBelongsToAgent(sid, agentId))) return c.json({ error: 'session not found' }, 404)
    // A run reads the history it started with and writes after it: a message taken out under it
    // would come back with its next write, or leave the model answering what is no longer there.
    // The session is held while the rows go, so a message sent meanwhile waits for a settled history.
    const holdId = `delete-${newId()}`
    if (claimSession(sid, holdId)) return c.json({ error: 'a run is in flight on this session', code: 'run_in_flight' }, 409)
    try {
        const deletedIds = await deleteConversationMessage(agentId, sid, c.req.param('mid'))
        if (!deletedIds) return c.json({ error: 'message not found', code: MESSAGE_NOT_FOUND }, 404)
        forgetCliThread(agentId, sid)
        return c.json({ deletedIds })
    } finally {
        releaseSession(holdId)
    }
})

const forkSchema = z.object({ thread: z.string().min(1), title: z.string().max(500) })

// A new conversation of the coworker, on a copy of the message: the one it comes from stays as it is.
// `thread` and `title` name the conversation as the hub shows it, for the way back.
sessionRoutes.post('/:sid/messages/:mid/fork', async c => {
    const agentId = c.req.param('id')!
    const sid = c.req.param('sid')
    if (!(await sessionBelongsToAgent(sid, agentId))) return c.json({ error: 'session not found' }, 404)
    const body = forkSchema.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'invalid fork' }, 400)
    const forked = await forkConversationMessage(agentId, sid, c.req.param('mid'), { sessionId: body.data.thread, title: body.data.title })
    if (!forked) return c.json({ error: 'message not found', code: MESSAGE_NOT_FOUND }, 404)
    return c.json(forked, 201)
})

const reactionSchema = z.object({ memberId: z.string().min(1), emoji: z.string().refine(isReactionEmoji), reacted: z.boolean() })

// A member's emoji on a message, set or taken back; the answer is every reaction the message now holds.
sessionRoutes.put('/:sid/messages/:mid/reactions', async c => {
    const agentId = c.req.param('id')!
    const sid = c.req.param('sid')
    const mid = c.req.param('mid')
    if (!(await sessionBelongsToAgent(sid, agentId))) return c.json({ error: 'session not found' }, 404)
    const body = reactionSchema.safeParse(await c.req.json().catch(() => null))
    if (!body.success) return c.json({ error: 'invalid reaction' }, 400)
    if (!(await sessionHoldsMessage(agentId, sid, mid))) return c.json({ error: 'message not found', code: MESSAGE_NOT_FOUND }, 404)
    await setReaction(agentId, sid, mid, body.data.memberId, body.data.emoji, body.data.reacted)
    return c.json({ reactions: await messageReactions(agentId, mid) })
})

const sessionPatchSchema = z.object({ archived: z.boolean() })

// An archived conversation refuses every run until it is restored: the one in flight is stopped first,
// so archiving a working thread is "stop and archive".
sessionRoutes.patch('/:sid', async c => {
    const agentId = c.req.param('id')!
    const sid = c.req.param('sid')
    const { archived } = sessionPatchSchema.parse(await c.req.json())
    if (!(await sessionBelongsToAgent(sid, agentId))) return c.json({ error: 'session not found' }, 404)
    if (archived) {
        const holder = sessionClaim(sid)
        if (holder) await abortRun(holder.runId)
    }
    await setSessionArchived(agentId, sid, archived)
    return c.json(await getSession(agentId, sid))
})

sessionRoutes.delete('/:sid', async c => {
    const agentId = c.req.param('id')!
    const sid = c.req.param('sid')
    if (!(await sessionBelongsToAgent(sid, agentId))) return c.json({ error: 'session not found' }, 404)
    const running = sessionClaim(sid)
    if (running) await abortRun(running.runId)
    const holdId = `delete-${newId()}`
    if (claimSession(sid, holdId)) return c.json({ error: 'a run is in flight on this session', code: 'run_in_flight' }, 409)
    try {
        await deleteSession(agentId, sid)
        forgetCliThread(agentId, sid)
        return c.body(null, 204)
    } finally {
        releaseSession(holdId)
    }
})
