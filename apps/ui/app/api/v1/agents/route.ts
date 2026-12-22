import { actorFromContext } from '@/app/api/_auth/access'
import { assertSpaceOwnedBy } from '@/app/api/_auth/ownership'
import { createAgentWithSetup } from '@/app/api/_services/agent-setup.service'
import { listBoardAgents } from '@/app/api/_services/board-agents.service'
import { startKickoff } from '@/app/api/_services/kickoff.service'
import { messageAuthorOf } from '@/app/api/_services/me.service'
import { apiRoute } from '@/app/api/v1/_lib/api-route'
import { boardAgentsForClient } from '@/app/api/v1/_lib/legacy-client'
import { accountLanguage, preferredLanguage } from '@/lib/foreman/language'
import { type CreatedCoworker, mobileApi } from '@rerun/contracts'

export const dynamic = 'force-dynamic'

export const GET = apiRoute(mobileApi.listAgents, { auth: 'member' }, async ({ req, ctx }) => boardAgentsForClient(req, await listBoardAgents(ctx)))

// The web's own creation, then its first message: the description, reformulated, or without one the
// coworker introducing itself when the build asks for it (`intro`). A coworker that arrives switched
// off for want of a plan slot gets no message, it could not run it. Creating in a Box takes `manage`
// on it, which createAgent checks.
export const POST = apiRoute(mobileApi.createAgent, { auth: 'member' }, async ({ req, ctx, body }): Promise<CreatedCoworker> => {
    await assertSpaceOwnedBy(ctx.workspace.id, body.spaceId)
    const { agentId, active } = await createAgentWithSetup({ name: body.name, description: body.description, look: body.look, workspaceId: ctx.workspace.id, spaceId: body.spaceId, actor: actorFromContext(ctx), emailLocalPart: body.emailLocalPart })
    const intro = !body.description && body.intro ? { name: body.name, language: accountLanguage(ctx.userLocale) ?? preferredLanguage(req.headers.get('accept-language')) ?? undefined } : undefined
    if (!active || (!body.description && !intro)) return { agentId, active, sessionId: null, runId: null }
    const kickoff = await startKickoff(agentId, body.description ? { description: body.description } : { intro }, await messageAuthorOf(ctx))
    return kickoff.ok ? { agentId, active, sessionId: kickoff.sessionId, runId: kickoff.runId } : { agentId, active, sessionId: null, runId: null }
})
