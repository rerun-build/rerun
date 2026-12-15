import 'server-only'

import { actorFromContext, callableEngineAgentIds } from '@/app/api/_auth/access'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { AgentChatTarget } from '@/app/api/_services/chat.service'
import type { ChatParams } from '@/lib/chat/start-chat'
import { supportsBrainSkillAudience, supportsForemanToolRules, supportsForemanVault, supportsServiceTarget } from '@/lib/engine/client'
import { featuresForActor } from '@/lib/workspace/features.server'
import { foremanEngineBrief, foremanTurnSurface } from './engine-brief'
import { mintForemanHubToken } from './hub-token'
import type { ForemanState } from './phase'
import { drawsPlanCard } from './subscription-offer'

type ForemanTurnChoice = Pick<ChatParams, 'connectionId' | 'model' | 'effort' | 'source' | 'call'> & { greeting?: boolean; typed?: boolean }

// What the engine is handed with every message to the Chief of Staff, whoever sends it: the
// instructions and the tools of where the workspace stands now, with a token that carries this
// member's rights.
export async function foremanTurnParams(ctx: WorkspaceContext, state: ForemanState, target: AgentChatTarget, { greeting = false, typed = false, connectionId, model, effort, ...turn }: ForemanTurnChoice): Promise<Omit<ChatParams, 'sessionId' | 'message' | 'author'>> {
    const actor = actorFromContext(ctx)
    const allowed = await featuresForActor(actor)
    return {
        ...turn,
        ...(allowed.modelPicker ? { connectionId, model, effort } : {}),
        foreman: { ...foremanEngineBrief(state, { greeting, typed, allowed, planCard: allowed.aiProviders && drawsPlanCard(state.client, turn.source), surface: foremanTurnSurface(state, turn.source), vault: await supportsForemanVault(target.conn), brainSkills: await supportsBrainSkillAudience(target.conn), serviceTarget: await supportsServiceTarget(target.conn), toolRules: await supportsForemanToolRules(target.conn) }), hubToken: mintForemanHubToken(ctx.workspace.id, ctx.userId) ?? undefined },
        callableAgentIds: await callableEngineAgentIds(actor),
    }
}
