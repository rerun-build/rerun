import { actorFromContext, type UserActor } from '@/app/api/_auth/access'
import { requireWorkspaceContext } from '@/app/api/_auth/ownership'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { agentTargetRefusal } from '@/lib/chat/agent-target-refusal'
import { callRequestSchema } from '@rerun/contracts'

type CallRequest = { actor: UserActor; agentId: string; callId: string; target: Awaited<ReturnType<typeof resolveAgentTarget>> }

// The start and the end of a call read the same request: who calls, which coworker, which call.
export async function readCallRequest(request: Request): Promise<CallRequest | Response> {
    let actor: UserActor
    try {
        actor = actorFromContext(await requireWorkspaceContext())
    } catch {
        return Response.json({ error: 'Unauthorized' }, { status: 401 })
    }
    const parsed = callRequestSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) return Response.json({ error: 'Missing coworker or call' }, { status: 400 })
    try {
        const target = await resolveAgentTarget(parsed.data.agentId, 'use', actor)
        return { actor, agentId: parsed.data.agentId, callId: parsed.data.callId, target }
    } catch (err) {
        return agentTargetRefusal(err)
    }
}
