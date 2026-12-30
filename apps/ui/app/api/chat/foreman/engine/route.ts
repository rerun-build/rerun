import { FOREMAN_AGENT_ID, isCallPickUp, parseHitlReply, reasoningEffortSchema, SESSION_ARCHIVED, type SessionKind, voiceCallSchema } from '@rerun/contracts'

import { MissingPermissionError, actorFromContext, assertRunInReach, runSessionsInReach, type Actor } from '@/app/api/_auth/access'
import { agentTargetRefusal } from '@/lib/chat/agent-target-refusal'
import { resolveAgentTarget, type AgentChatTarget } from '@/app/api/_services/chat.service'
import { addPickedAppsToVault } from '@/app/api/_services/vault-install.service'
import { sendTurn } from '@/lib/chat/send-turn'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { messageAuthorOf } from '@/app/api/_services/me.service'
import { requestTimeZone } from '@/lib/i18n/request-locale'
import { getWorkspaceConnection, NoEngineError } from '@/app/api/_services/workspace-engine.service'
import { embedTextShared } from '@/lib/services/embed'
import { cancelRun, getRun, supportsForemanVault } from '@/lib/engine/client'
import { cancelForemanSessionRuns, copyToShippedForemanRow, engineSessionOf, findForemanGeneral, loadForemanConversation, loadForemanConversationById, startEngineConversation } from '@/lib/foreman/conversation'
import { foremanTurnParams } from '@/lib/foreman/engine-turn'
import { isKickoffText } from '@/lib/foreman/kickoff-marker'
import { readAnswers, writeAnswers } from '@/lib/foreman/profile'
import { shownLanguage } from '@/lib/foreman/language'
import { loadForemanState } from '@/lib/foreman/state'
import { pendingForemanInstall, type ForemanProfile } from '@/lib/foreman/phase'
import { resolveForemanSurface } from '@/lib/foreman/surface.server'
import { chiefOfStaffRefusal, workspaceHasChiefOfStaff } from '@/lib/foreman/availability.server'
import { drawsPlanCard } from '@/lib/foreman/subscription-offer'
import { clientOf } from '@/app/api/v1/_lib/client-platform'
import { clientDrawsVaultForm } from '@/app/api/v1/_lib/legacy-client'
import { randomUuid } from '@/lib/random-uuid'

// The foreman of every workspace past its onboarding, running on the workspace's engine. The loop,
// the model and the transcript are the engine's; the hub only hands it, on every turn, the
// instructions and the tools of where the workspace stands now, then pipes the stream back as it
// does for an agent. The model is picked as
// for an agent, a Claude or Codex subscription included, which the hub cannot reach.

type EngineForemanBody = { sessionId?: unknown; text?: unknown; connectionId?: unknown; model?: unknown; effort?: unknown; queued?: unknown; kind?: unknown; call?: unknown; healthCard?: unknown }

function requestedKind(kind: unknown): SessionKind | null {
    return kind === 'general' || kind === 'thread' ? kind : null
}

async function authorize(): Promise<Awaited<ReturnType<typeof requireWorkspaceContext>> | Response> {
    let ctx: Awaited<ReturnType<typeof requireWorkspaceContext>>
    try {
        ctx = await requireWorkspaceContext()
    } catch {
        return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }
    if (ctx.authUser.is_anonymous) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    if (!(await workspaceHasChiefOfStaff(ctx.workspace.id))) return chiefOfStaffRefusal()
    return ctx
}

export async function POST(req: Request): Promise<Response> {
    const ctx = await authorize()
    if (ctx instanceof Response) return ctx

    let body: EngineForemanBody
    try {
        body = (await req.json()) as EngineForemanBody
    } catch {
        return Response.json({ error: 'Invalid request body' }, { status: 400 })
    }

    let sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
    const text = typeof body.text === 'string' ? body.text.trim() : ''
    if (!sessionId || !text) return Response.json({ error: 'Missing session id or message' }, { status: 400 })
    // Like a coworker, the foreman recalls its memories with the embedding of this message before it
    // calls its model: asked for now, it is under way by the time the engine does.
    embedTextShared(ctx.workspace.id, text).catch(() => {})
    const connectionId = typeof body.connectionId === 'string' ? body.connectionId : undefined
    const model = typeof body.model === 'string' ? body.model : undefined
    const effort = reasoningEffortSchema.nullable().optional().catch(undefined).parse(body.effort)
    const queued = body.queued === true
    // A call this hub cannot read is dropped: the turn still goes, the usual way.
    const call = voiceCallSchema.optional().catch(undefined).parse(body.call)

    // The zone only helps the Chief of Staff: a request it cannot be read from still sends.
    const timezone = await requestTimeZone().catch(() => undefined)
    let existing = await engineSessionOf(ctx, sessionId)
    if (existing?.archived && !existing.formerGeneral) return Response.json({ error: SESSION_ARCHIVED }, { status: 409 })
    // General was reset while this client still held it (an app build that predates the reset, a tab
    // asleep through it): the message goes to General as it is now, or opens one under an id of its own.
    const formerGeneral = !!existing?.formerGeneral
    if (formerGeneral) {
        existing = null
        sessionId = randomUuid()
    }

    // The app sends its platform (`x-rerun-client`), the web nothing.
    const state = { ...(await loadForemanState(ctx, shownLanguage(req.headers), clientOf(req)?.platform ?? 'web')), drawsVaultForm: clientDrawsVaultForm(req) }
    const relaunch = !!state.subscriptionRelaunch && drawsPlanCard(state.client, 'dashboard')
    if (!existing && (await resolveForemanSurface(ctx.workspace.id, state, { canClaim: true })) !== 'engine') return Response.json({ error: 'foreman_unavailable' }, { status: 409 })

    // The first words the welcome page left owed: said once, and spent only once the engine took the
    // turn, so a machine that was not answering yet leaves them owed for the next load.
    // Never spent by the organization's team: they are owed to the people of the workspace.
    const greeting = isKickoffText(text)
    if (greeting && (ctx.organizationStaff || !state.answers.onboarding?.greetPending)) return Response.json({ error: 'greeting_spent' }, { status: 409 })

    // A new conversation is a thread unless the client opens General. A client older than threads
    // names neither: its first conversation becomes General, every later one a thread. A General
    // someone already spoke in is continued, whatever id the client made up for it.
    let kind: SessionKind = 'thread'
    if (!existing) {
        const general = await findForemanGeneral(ctx).catch(() => null)
        kind = formerGeneral ? 'general' : (requestedKind(body.kind) ?? (general ? 'thread' : 'general'))
        if (kind === 'general' && general) {
            sessionId = general.id
            existing = { engineSessionId: general.engineSessionId, archived: false, formerGeneral: false }
        }
    }

    let target: AgentChatTarget
    try {
        target = await resolveAgentTarget(FOREMAN_AGENT_ID, 'chiefOfStaff.use', actorFromContext(ctx))
    } catch (err) {
        // The machine went away under a conversation that was already going: the browser hides the
        // foreman, which only exists beside a machine.
        if (err instanceof NoEngineError) return Response.json({ error: 'foreman_unavailable' }, { status: 409 })
        if (err instanceof MissingPermissionError) return agentTargetRefusal(err)
        return Response.json({ error: `Engine error: ${err instanceof Error ? err.message : 'Failed to start chat'}` }, { status: 502 })
    }

    return sendTurn({
        target,
        text,
        sender: ctx,
        author: await messageAuthorOf(ctx, timezone),
        queued,
        signal: req.signal,
        engine: () => foremanTurnParams(ctx, state, target, { connectionId, model, effort, source: 'dashboard', call, ...(body.healthCard === true && !ctx.organizationStaff ? { healthCard: true } : {}), greeting, typed: !greeting && !parseHitlReply(text) }),
        conversationId: sessionId,
        engineSessionId: existing?.engineSessionId ?? undefined,
        log: 'agent=foreman',
        preview: greeting || isCallPickUp(text) ? null : text,
        // The first words the welcome page left owed, and the one relaunch of the plan card where it is
        // drawn, are spent once the engine took the turn.
        started: async () => {
            if (!greeting && !relaunch) return
            const answers = await readAnswers(ctx)
            const appsFiled = greeting && answers.onboarding?.appsPending ? await filePendingApps(answers.tools ?? [], actorFromContext(ctx)) : false
            const onboarding = greeting ? { ...answers.onboarding, greetPending: false, ...(appsFiled ? { appsPending: false } : {}) } : answers.onboarding
            const relaunched = relaunch ? { ...answers.foreman, subscriptionOffer: { ...answers.foreman?.subscriptionOffer, relaunchedAt: new Date().toISOString() } } : answers.foreman
            const foreman = greeting ? await withInstallPlayedOnce(relaunched, target) : relaunched
            await writeAnswers(ctx, { ...answers, onboarding, foreman }, false)
        },
        open: async engineSessionId => {
            await startEngineConversation(ctx, sessionId, engineSessionId, text, kind)
            return sessionId
        },
        recorded: copyToShippedForemanRow,
    })
}

// The conversation the column opens on: this person's General on the engine. With a session id,
// that conversation, General or a thread, with its transcript and the run still going in it.
// `paged=1` (the web column, the desktop dock, the mobile Home) reads its last turns only; without it,
// the whole of it.
export async function GET(req: Request): Promise<Response> {
    const ctx = await authorize()
    if (ctx instanceof Response) return ctx

    // A transcript that cannot be read, the machine asleep or gone, is not an error the column can
    // act on: it opens empty.
    const params = new URL(req.url).searchParams
    const sessionId = params.get('sessionId')
    const options = { paged: params.get('paged') === '1' }
    if (sessionId) {
        const conversation = await loadForemanConversationById(ctx, sessionId, options).catch(err => {
            console.error('[foreman] failed to read the engine conversation:', err)
            return null
        })
        // `messages` stays at the top for the clients that only ever read the transcript here.
        return Response.json(conversation ?? { messages: [] })
    }

    const conversation = await loadForemanConversation(ctx, options).catch(err => {
        console.error('[foreman] failed to read the engine conversation:', err)
        return null
    })
    return Response.json(conversation)
}

// Stop. Closing the stream alone would leave the run going on the engine, still spending credit on
// an answer nobody reads.
export async function DELETE(req: Request): Promise<Response> {
    const ctx = await authorize()
    if (ctx instanceof Response) return ctx

    const params = new URL(req.url).searchParams
    const runId = params.get('runId')
    const sessionId = params.get('sessionId')
    if (!runId && !sessionId) return Response.json({ error: 'Missing run id' }, { status: 400 })

    try {
        // The session goes first: cancelling a run frees the conversation on the engine, and a message
        // waiting behind it starts its own run at once. Listed after that, the new run would be swept
        // away too. The run this tab streamed is then stopped by name, which also works on an engine
        // that cannot list the foreman's runs yet. A run listed but not confirmed stopped may still be
        // running: the column says so and follows it again.
        const leftGoing = sessionId ? await cancelForemanSessionRuns(ctx, sessionId).catch(err => (runId ? [] : Promise.reject(err))) : []
        if (runId && !leftGoing.includes(runId)) {
            const conn = await getWorkspaceConnection(ctx.workspace.id)
            // A run is stopped by the member whose conversation it runs in, never by another.
            const run = await getRun(conn, FOREMAN_AGENT_ID, runId)
            assertRunInReach(await runSessionsInReach(FOREMAN_AGENT_ID, [run.sessionId], actorFromContext(ctx)), run)
            await cancelRun(conn, FOREMAN_AGENT_ID, runId)
        }
        if (leftGoing.length > 0) return Response.json({ error: 'The run did not stop', leftGoing }, { status: 502 })
    } catch (err) {
        return Response.json({ error: err instanceof Error ? err.message : 'Failed to stop the run' }, { status: 502 })
    }
    return Response.json({ ok: true })
}

// A box too old for install_complete reads an organization's install instructions on the greeting only
// (RER-1580): that turn plays them, so they are done there, rather than coming back on every turn once
// the box is updated.
async function withInstallPlayedOnce(foreman: ForemanProfile | undefined, target: AgentChatTarget): Promise<ForemanProfile | undefined> {
    if (!foreman?.setup || !pendingForemanInstall(foreman) || (await supportsForemanVault(target.conn))) return foreman
    return { ...foreman, setup: { ...foreman.setup, completedAt: new Date().toISOString() } }
}

// The machine took the greeting turn, so its Vault answers: the apps picked on the phone that the close
// of the onboarding could not file go there now. True once filed; a failure keeps them in `tools`, which the Chief of Staff reads.
async function filePendingApps(slugs: string[], actor: Actor): Promise<boolean> {
    try {
        await addPickedAppsToVault(slugs, actor)
        return true
    } catch (err) {
        console.error('[foreman] the apps picked at the onboarding were not filed in the Vault', err instanceof Error ? err.message : err)
        return false
    }
}
