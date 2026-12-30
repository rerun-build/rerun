import { actorFromContext, type UserActor } from '@/app/api/_auth/access'
import { personRunIn, personRunParams, type PersonRun } from '@/app/api/_auth/permissions'
import { AuthorizationError } from '@/app/api/_auth/errors'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { createSessionRow, ensureSessionRow, findGeneralSession, getExistingSession, resolveAgentTarget } from '@/app/api/_services/chat.service'
import { messageAuthorOf } from '@/app/api/_services/me.service'
import { cardNoLongerWaits } from '@/app/api/_services/reply.service'
import { requestTimeZone } from '@/lib/i18n/request-locale'
import { embedTextShared } from '@/lib/services/embed'
import { sendTurn } from '@/lib/chat/send-turn'
import { supportsMessageEdit } from '@/lib/engine/client'
import { stripAttachmentsRef } from '@/lib/chat/attachments-marker'
import { isConversationId } from '@/lib/chat/conversation-id'
import { agentTargetRefusal, COWORKER_UNAVAILABLE } from '@/lib/chat/agent-target-refusal'
import { installSessionTitle, parseInstallMessage } from '@/lib/chat/install-marker'
import { nameThreadAfter } from '@/lib/foreman/conversation'
import { preferredLanguage } from '@/lib/foreman/language'
import { stripVoiceMarker } from '@/lib/voice/marker'
import { FOREMAN_AGENT_ID, MESSAGE_EDIT_ENGINE_OUTDATED, MESSAGE_NOT_FOUND, REQUEST_ALREADY_ANSWERED, SESSION_ARCHIVED, SESSION_NOT_FOUND, engineMessageIdOf, parseHitlReply, parseQuote, reasoningEffortSchema, type MessageAuthor, type SessionKind, type SessionSource, CALL_SESSION_TITLE, isCallPickUp, voiceCallSchema } from '@rerun/contracts'
import { turnRulesFor } from '@/lib/workspace/features.server'
import { serverTiming, withServerTiming } from '@/lib/perf/server-timing'
import { withRequestMemo } from '@/lib/server/request-memo'

type ChatRequestBody = {
    agentId?: unknown
    sessionId?: string
    text?: unknown
    connectionId?: string
    model?: string
    effort?: unknown
    call?: unknown
    source?: SessionSource
    queued?: boolean
    // `general` opens the coworker's main conversation when no `sessionId` names it yet. Read only
    // on a new conversation; an install always runs in a thread of its own.
    kind?: SessionKind
    // The message this one replaces, with everything after it: an edited message, a reply asked
    // again. Its id as the chat holds it (`engine-<row id>`).
    replaceFrom?: unknown
    // The card this message answers, by its tool call id: refused once the conversation no longer
    // waits on it.
    answering?: unknown
    healthCard?: unknown
}

// A code rather than the engine's sentence: the chat turns it into a notice that opens a new
// conversation, instead of a red box quoting the engine.
const sessionNotFound = () => Response.json({ error: SESSION_NOT_FOUND }, { status: 404 })

// Every guard below reads the caller's session: inside one request, they share that read.
export async function POST(request: Request) {
    return withRequestMemo(() => send(request))
}

async function send(request: Request) {
    // Reject unauthenticated callers up front. resolveAgentTarget below also
    // enforces that the agent belongs to this workspace (defense in depth).
    let author: MessageAuthor
    // Read once here and handed to every check below: nothing shares a read between the calls of a
    // route handler, so each one left to find the caller again would ask the database for it.
    let actor: UserActor
    let personPromise: Promise<PersonRun>
    let workspaceId: number
    let callerEmail: string | null
    let rulesRead: Promise<{ rules: Awaited<ReturnType<typeof turnRulesFor>> } | { error: unknown }>
    const timing = serverTiming()
    try {
        const ctx = await timing.measure('auth', requireWorkspaceContext())
        callerEmail = ctx.userEmail
        actor = actorFromContext(ctx)
        workspaceId = ctx.workspace.id
        // Read alongside the body and awaited inside the engine call's try: a failure fails the send
        // rather than letting it through with every coworker callable.
        personPromise = personRunParams(actor)
        personPromise.catch(() => {})
        // What the workspace's organization lets a turn choose, read while the coworker is.
        rulesRead = turnRulesFor(actor, ctx.workspace).then(
            rules => ({ rules }),
            error => ({ error }),
        )
        // The zone only helps the Chief of Staff: a request it cannot be read from still sends.
        author = await timing.measure('author', async () => messageAuthorOf(ctx, await requestTimeZone().catch(() => undefined)))
    } catch {
        return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }

    // A malformed body is not exceptional here: the Next proxy truncates anything over its
    // 10MB cap, and an unhandled parse error would answer 500 with an empty body, which the
    // AI SDK turns into an Error with no message at all.
    let body: ChatRequestBody
    try {
        body = await request.json()
    } catch {
        return Response.json({ error: 'Invalid request body' }, { status: 400 })
    }

    const { agentId, connectionId, model, source, queued } = body
    // A level this hub does not know is dropped rather than refused: the message still goes, on the
    // coworker's own effort.
    const effort = reasoningEffortSchema.nullable().optional().catch(undefined).parse(body.effort)
    let { sessionId } = body
    // A call this hub cannot read is dropped: the turn still goes, the usual way.
    const call = voiceCallSchema.optional().catch(undefined).parse(body.call)

    if (typeof agentId !== 'string') {
        return Response.json({ error: 'Missing coworker id' }, { status: 400 })
    }
    // The Chief of Staff is talked to on its own route, which writes its brief and keeps each member's
    // conversations apart: refused before anything is read, written or paid for.
    if (agentId === FOREMAN_AGENT_ID) return Response.json({ error: COWORKER_UNAVAILABLE }, { status: 400 })

    const text = typeof body.text === 'string' ? body.text : ''

    if (!text) {
        return Response.json({ error: 'Missing message text' }, { status: 400 })
    }

    const replaceFrom = typeof body.replaceFrom === 'string' ? engineMessageIdOf(body.replaceFrom) : null
    const answering = typeof body.answering === 'string' && body.answering ? body.answering : null
    if (body.replaceFrom != null && (!replaceFrom || !sessionId)) {
        return Response.json({ error: MESSAGE_NOT_FOUND }, { status: 404 })
    }

    // Not a conversation row's id (an engine session id carried into a chat link, typically): no
    // conversation can carry it. Refused before the embedding below, which a message that is never
    // sent would only waste.
    if (sessionId && !isConversationId(sessionId)) {
        console.warn(`[CHAT SESSION INVALID] agent=${agentId} session=${sessionId}`)
        return sessionNotFound()
    }

    // The coworker will ask for the embedding of this message to recall its memories, before it calls
    // its model: asked for now, it is under way by the time the engine does.
    embedTextShared(workspaceId, text).catch(() => {})

    // The conversation the request names is looked up while the coworker is: neither read waits on
    // the other. Its failure is answered further down, where it is awaited.
    const namedSession = sessionId ? getExistingSession(sessionId, actor) : null
    namedSession?.catch(() => {})

    // Its row named by its uuid comes this far.
    let target: Awaited<ReturnType<typeof resolveAgentTarget>>
    try {
        // Answering a card the coworker left waiting takes `conversations.answer`; any other message `coworkers.use`.
        target = await timing.measure('target', resolveAgentTarget(agentId, parseHitlReply(text) ? 'conversations.answer' : 'coworkers.use', actor))
    } catch (err) {
        return agentTargetRefusal(err)
    }
    if (target.engineAgentId === FOREMAN_AGENT_ID) return Response.json({ error: COWORKER_UNAVAILABLE }, { status: 400 })
    // An older engine drops `replaceFrom` and only appends: the edit would show, then the old
    // messages would come back with the next reload.
    if (replaceFrom && !(await supportsMessageEdit(target.conn))) {
        return Response.json({ error: MESSAGE_EDIT_ENGINE_OUTDATED }, { status: 409 })
    }

    // A voice message carries its audio as a marker appended to the transcript; the session title
    // is about what was said, not about the file nor the passage a reply quotes. An install is named
    // after the setup it starts, never after a summary of its guide.
    const install = parseInstallMessage(text)
    const quoted = parseQuote(text)
    // A call opens on the cue of its pick-up, which nobody said: it is named a call, never after the cue.
    const pickUp = isCallPickUp(text)
    const sessionTitleSeed = install ? installSessionTitle(install.agentName) : pickUp ? CALL_SESSION_TITLE : stripVoiceMarker(stripAttachmentsRef(quoted?.text ?? text)) || (quoted?.quote.text ?? '')

    // A tab that opens General before anyone spoke in it has no session id: the row may still exist,
    // written by another tab or another member a moment ago, and then it is the one to continue.
    let general = body.kind === 'general' && !sessionId && !install
    if (general) {
        const existing = await findGeneralSession(agentId).catch(() => null)
        if (existing) sessionId = existing.id
    }

    // Resolve the engine session id for an existing conversation.
    let engineSessionId: string | undefined
    if (sessionId) {
        let existing: Awaited<ReturnType<typeof getExistingSession>>
        try {
            existing = await timing.measure('session', namedSession ?? getExistingSession(sessionId, actor))
        } catch (err) {
            // Missing, in another workspace, or in a Box the caller cannot use: all the same to the
            // caller, a conversation that is not there, so the chat offers a new one instead of a retry.
            if (err instanceof AuthorizationError) return sessionNotFound()
            console.error(`[CHAT SESSION] agent=${agentId} session=${sessionId} could not be resolved:`, err)
            return Response.json({ error: 'Failed to resolve session' }, { status: 500 })
        }
        // A tab of one coworker holding another one's conversation: the engine would answer with a
        // raw 404, since the session lives in the other coworker's database.
        if (existing.agentId !== agentId) {
            console.warn(`[CHAT SESSION MISMATCH] agent=${agentId} session=${sessionId} owner=${existing.agentId}`)
            return sessionNotFound()
        }
        if (existing.archived && (!existing.formerGeneral || install)) return Response.json({ error: SESSION_ARCHIVED }, { status: 409 })
        if (existing.archived) {
            // General was reset while this client still held it (an app build that predates the reset,
            // a tab asleep through it): the message goes to General as it is now, or opens it.
            const current = await findGeneralSession(agentId).catch(() => null)
            general = true
            sessionId = current?.id
            engineSessionId = current?.engineSessionId ?? undefined
        } else {
            engineSessionId = existing.engineSessionId ?? undefined
            // A reply asked again resends an answer on purpose: only a card's own button names it.
            if (answering && !replaceFrom && (await cardNoLongerWaits(sessionId, answering, actor))) return Response.json({ error: REQUEST_ALREADY_ANSWERED }, { status: 409 })
        }
    }

    const isNew = !sessionId
    const ruled = await timing.measure('rules', rulesRead)
    if ('error' in ruled) throw ruled.error
    const { rules } = ruled
    const choice = rules.modelChoice ? { connectionId, model, effort } : {}
    const privateSetup = rules.privateSetup ? { privateSetup: true } : {}
    const turn = await timing.measure('turn', sendTurn({
        target,
        text,
        sender: actor,
        author,
        queued: queued === true,
        signal: request.signal,
        // Only a card checked above is named to the webhook: an edit and a reset General skip the check.
        answering: isNew || replaceFrom || general ? null : answering,
        engine: async () => ({ ...choice, ...privateSetup, ...(call && { call }), ...(body.healthCard === true && !actor.organizationStaff ? { healthCard: true } : {}), source, ...personRunIn(await personPromise, target.access), ...(replaceFrom && { replaceFrom }), install: !!install && isNew, userLanguage: install && isNew ? (preferredLanguage(request.headers.get('accept-language')) ?? undefined) : undefined }),
        conversationId: sessionId,
        engineSessionId,
        log: `agent=${agentId}`,
        preview: install || pickUp ? null : text,
        sessionGone: sessionNotFound,
        // Started now and not awaited: the response is the coworker's stream, which `after` would wait
        // out, and the teammate has to hear of it while the coworker is still answering. Loaded here, so
        // a message that mentions nobody never loads the members and push modules a mention needs.
        recorded: async conversationId => {
            if (install || !text.includes('@')) return
            void import('@/app/api/_services/mention.service')
                .then(({ notifyMentions }) => notifyMentions({ agentId, conversationId, target, senderId: actor.userId, author, text }))
                .catch(err => console.error('[mention] failed to notify', err))
        },
        // The agent's install already runs in another conversation: the chat opens that one rather
        // than a second install. Its row is mirrored here in case the run that opened it never got
        // that far.
        answerBusy: async busy => {
            if (busy?.code !== 'install_in_flight' || !busy.sessionId || !install) return null
            const installSessionId = await ensureSessionRow(agentId, busy.sessionId, sessionTitleSeed, { source })
            return Response.json({ error: 'install_in_flight', sessionId: installSessionId }, { status: 409 })
        },
        open: async newEngineSessionId => {
            const rowId = await createSessionRow(agentId, newEngineSessionId, sessionTitleSeed, null, source, general ? 'general' : 'thread', install || pickUp ? null : sessionTitleSeed)
            // General keeps its name; a thread is named after what it opens with, unless someone
            // renamed it while the title was being written.
            if (!install && !general && !pickUp) {
                nameThreadAfter(rowId, sessionTitleSeed, workspaceId)
            }
            return rowId
        },
    }))
    return withServerTiming(turn, timing, callerEmail)
}
