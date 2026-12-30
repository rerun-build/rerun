import { FOREMAN_AGENT_ID, enginePersonRequestSchema, isUuid, type EnginePerson, type PermissionKey } from '@rerun/contracts'

import { assertAgentAccess, deniedCode, memberActor, type BoxAccess, type UserActor } from '@/app/api/_auth/access'
import { assertPermissionAt, personRunIn, personRunParams } from '@/app/api/_auth/permissions'
import { authenticateEngineToken } from '@/app/api/_services/workspace-engine.service'
import { bearerToken } from '@/lib/secure-compare'
import { createServiceRoleClient } from '@/supabase/serviceRole'
import { selectMaybeSingle } from '@/supabase/supabase-helpers'

// What a person may do now with a coworker of the machine that asks: see its screen, have it work. Asked
// with the engine key, which names the workspace. Every coworker of the machine can read that key, so the
// answer never holds the token that speaks for the person.
export const dynamic = 'force-dynamic'

const NO_ACCESS: EnginePerson = { computer: false, run: null }

async function refusedAsNull<T>(check: Promise<T>): Promise<T | null> {
    try {
        return await check
    } catch (err) {
        if (deniedCode(err)) return null
        throw err
    }
}

// The Chief of Staff sits in no Box to narrow the person's role to.
async function runOf(actor: UserActor, access: BoxAccess | undefined): Promise<EnginePerson['run']> {
    const { callableAgentIds, permissions = [], brainReader } = personRunIn(await personRunParams(actor), access)
    return brainReader ? { ...(callableAgentIds ? { callableAgentIds } : {}), permissions, brainReader } : null
}

async function accessOf(actor: UserActor, rowId: string): Promise<EnginePerson> {
    const reached = await refusedAsNull(assertAgentAccess(rowId, 'use', actor))
    if (!reached) return NO_ACCESS
    const holds = async (key: PermissionKey) => (await refusedAsNull(assertPermissionAt(actor, key, reached.access).then(() => true))) ?? false
    const [computer, asks, answers] = await Promise.all([holds('computers.use'), holds('coworkers.use'), holds('conversations.answer')])
    return { computer, run: asks || answers ? await runOf(actor, rowId === FOREMAN_AGENT_ID ? undefined : reached.access) : null }
}

export async function POST(req: Request): Promise<Response> {
    const engine = await authenticateEngineToken(bearerToken(req))
    if (!engine) return new Response('Unauthorized', { status: 401 })
    const asked = enginePersonRequestSchema.safeParse(await req.json().catch(() => null))
    if (!asked.success) return new Response('Invalid request', { status: 400 })
    const { personId, agentId } = asked.data
    if (!isUuid(personId)) return Response.json(NO_ACCESS)

    // The machine stops what it does for someone who has no access: a read that failed is not that answer.
    const supabase = createServiceRoleClient()
    const [membership, coworker] = await Promise.all([
        selectMaybeSingle(supabase, 'workspace_members', ['user_id'] as const, { user_id: personId, workspace_id: engine.workspaceId }),
        agentId === FOREMAN_AGENT_ID ? { data: { id: FOREMAN_AGENT_ID }, error: null } : selectMaybeSingle(supabase, 'agents', ['id'] as const, { engine_agent_id: agentId, workspace_id: engine.workspaceId }),
    ])
    if (membership.error || coworker.error) return new Response('Try again later', { status: 503 })
    if (!membership.data || !coworker.data) return Response.json(NO_ACCESS)

    const actor = await memberActor(engine.workspaceId, personId)
    if (!actor) return new Response('Try again later', { status: 503 })
    return Response.json(await accessOf(actor, coworker.data.id))
}
