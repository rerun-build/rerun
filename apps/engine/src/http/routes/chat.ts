import { approvalApproverId, APPROVER_ONLY, chatRequestSchema, ENGINE_SESSION_NOT_FOUND, isRecord, isCoworkerIntro, MESSAGE_NOT_FOUND, SESSION_ARCHIVED, type SessionSource } from '@rerun/contracts'
import { Hono } from 'hono'
import { getAgent } from '../../agents/registry.js'
import { claimInstallSession } from '../../agents/setup.js'
import { touchMember } from '../../db/repos/members.js'
import { createSession, getSession, isArchived } from '../../db/repos/sessions.js'
import { truncateSessionFrom } from '../../db/repos/messages.js'
import { forgetCliThread } from '../../agents/cli-threads.js'
import { startRun } from '../../db/repos/runs.js'
import { agentDisabled } from '../../lib/errors.js'
import { logger } from '../../lib/logger.js'
import { newId } from '../../lib/ids.js'
import { runAgent } from '../../runtime/loop.js'
import { dropHeldMessage } from '../../runtime/held-trigger.js'
import { claimSession, releaseSession, sessionClaim } from '../../runtime/run-control.js'
import { mergeRunStream } from '../../runtime/run-stream-merge.js'
import { toResumableStreamResponse } from '../../runtime/stream.js'
import { storedPendingHitl } from '../../runtime/conversation-free.js'
import { decodeJsonString } from '../../lib/json.js'
import type { LoadedAgent } from '../../agents/types.js'

export const chatRoutes = new Hono()

async function resolveSession(agentId: string, sessionId: string | undefined, source: SessionSource) {
    if (sessionId) {
        const session = await getSession(agentId, sessionId)
        return session ?? null
    }
    return createSession(agentId, undefined, undefined, source)
}

// The approver of a card the conversation waits on, when the message comes from anyone else: whatever
// they wrote would read as the answer. Only a card addressed to the approver the coworker still has
// counts, so a cleared or changed setting (a member who left) frees the cards it addressed.
async function awaitedApprover(agent: LoadedAgent, sessionId: string, authorId: string | undefined) {
    const approver = agent.config.approver
    if (!approver || authorId === approver.id) return null
    const pending = await storedPendingHitl(agent.id, sessionId)
    const input = decodeJsonString(pending?.input)
    if (pending?.toolName !== 'request_approval' || !isRecord(input)) return null
    return approvalApproverId(input) === approver.id ? approver : null
}

// The panel of a coworker on the web says `builder`, every other chat of Rerun `dashboard`.
const IN_APP_SOURCES: readonly SessionSource[] = ['dashboard', 'builder']

chatRoutes.post('/chat', async c => {
    const receivedAt = Date.now()
    const agentId = c.req.param('id')!
    const agent = await getAgent(agentId)
    if (!agent.config.enabled) throw agentDisabled()
    const body = chatRequestSchema.parse(await c.req.json())
    if (body.author) void touchMember(body.author).catch(err => logger.warn({ err }, 'touch member failed'))
    const runAgentView = agent.config.kind === 'foreman' && body.foreman ? { ...agent, brief: body.foreman } : agent
    const source = body.source ?? 'dashboard'
    const claim = body.install && !body.sessionId ? await claimInstallSession(agentId, () => createSession(agentId, undefined, undefined, source)) : null
    if (claim && 'inFlight' in claim) return c.json({ error: 'the installation is already under way in another conversation', code: 'install_in_flight', sessionId: claim.inFlight }, 409)
    const session = claim ? claim.session : await resolveSession(agentId, body.sessionId, source)
    if (!session) return c.json({ error: ENGINE_SESSION_NOT_FOUND }, 404)
    if (isArchived(session)) return c.json({ error: 'this conversation is archived', code: SESSION_ARCHIVED, sessionId: session.id }, 409)
    const approver = await awaitedApprover(agent, session.id, body.author?.id)
    if (approver) return c.json({ error: `only ${approver.name} answers the approval this conversation waits on`, code: APPROVER_ONLY, approver }, 403)
    const override = { connectionId: body.connectionId, provider: body.provider, model: body.model, effort: body.effort }
    const runId = newId()
    const holder = claimSession(session.id, runId, body.author?.id)
    if (holder) {
        // `startedAt` lets the dashboard say how long the conversation has been busy and offer to
        // stop it, instead of showing a dead end the user cannot act on.
        const claim = sessionClaim(session.id)
        return c.json({ error: 'a run is already in flight on this session', code: 'run_in_flight', runId: holder, sessionId: session.id, startedAt: claim ? new Date(claim.claimedAt).toISOString() : null, authorId: claim?.authorId ?? null }, 409)
    }
    // A message held by the screening reaches a model only when a person runs it anyway. Only a
    // conversation a trigger opened can hold one.
    if (session.source === 'trigger') {
        await dropHeldMessage(agentId, session.id).catch(err => {
            releaseSession(runId)
            throw err
        })
    }
    if (body.replaceFrom) {
        const removed = await truncateSessionFrom(agentId, session.id, body.replaceFrom).catch(err => {
            releaseSession(runId)
            throw err
        })
        if (!removed) {
            releaseSession(runId)
            return c.json({ error: 'message not found', code: MESSAGE_NOT_FOUND }, 404)
        }
        forgetCliThread(agentId, session.id)
    }
    const run = await startRun(agent.id, session.id, runId).catch(err => {
        releaseSession(runId)
        throw err
    })
    const response = toResumableStreamResponse(run.id, async writer => {
        try {
            const agentRun = await runAgent(runAgentView, session.id, body.message, override, writer, run.id, { source: 'chat', author: body.author, userLanguage: claim || isCoworkerIntro(body.message) ? body.userLanguage : undefined, callableAgentIds: body.callableAgentIds, permissions: body.permissions, brainReader: body.brainReader, hubToken: body.hubToken, teamRequests: body.teamRequests, healthCard: body.healthCard, privateSetup: body.privateSetup, call: body.call, receivedAt, ...(body.general ? { general: true as const } : {}), ...(IN_APP_SOURCES.includes(source) ? { inApp: true as const } : {}) })
            mergeRunStream(writer, agentRun)
        } catch (err) {
            // runAgent registers the run's abort controller itself, and unregistering it is what
            // frees the session. It never got that far here, so free the claim by hand.
            releaseSession(run.id)
            throw err
        }
    })
    response.headers.set('x-session-id', session.id)
    response.headers.set('x-run-id', run.id)
    return response
})
