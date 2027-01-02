import 'server-only'

import { actorFromContext } from '@/app/api/_auth/access'
import { personRunParams } from '@/app/api/_auth/permissions'
import type { WorkspaceContext } from '@/app/api/_auth/ownership'
import type { AgentChatTarget } from '@/app/api/_services/chat.service'
import type { ChatParams } from '@/lib/chat/start-chat'
import { supportsBrainSkillAudience, supportsForemanToolRules, supportsForemanVault, supportsMcpSignInVault, supportsServiceTarget, supportsThreadNote, supportsVaultFromAgentKeys } from '@/lib/engine/client'
import { featuresForActor } from '@/lib/workspace/features.server'
import { foremanEngineBrief, foremanTurnSurface } from './engine-brief'
import type { ForemanState } from './phase'
import { drawsPlanCard } from './subscription-offer'

type ForemanTurnChoice = Pick<ChatParams, 'connectionId' | 'model' | 'effort' | 'source' | 'call' | 'healthCard'> & { greeting?: boolean; typed?: boolean }

// What the engine is handed with every message to the Chief of Staff, whoever sends it: the
// instructions and the tools of where the workspace stands now, with what this member's role holds and
// a token that carries their rights. The token rides in the brief, where an engine that predates the
// chat request's own reads it.
export async function foremanTurnParams(ctx: WorkspaceContext, state: ForemanState, target: AgentChatTarget, { greeting = false, typed = false, connectionId, model, effort, ...turn }: ForemanTurnChoice): Promise<Omit<ChatParams, 'sessionId' | 'message' | 'author'>> {
    const actor = actorFromContext(ctx)
    const [allowed, { hubToken, ...person }] = await Promise.all([featuresForActor(actor), personRunParams(actor)])
    return {
        ...turn,
        ...(allowed.modelPicker ? { connectionId, model, effort } : {}),
        foreman: { ...foremanEngineBrief(state, { greeting, typed, allowed, planCard: allowed.aiProviders && allowed.credits && drawsPlanCard(state.client, turn.source), surface: foremanTurnSurface(state, turn.source), vault: await supportsForemanVault(target.conn), brainSkills: await supportsBrainSkillAudience(target.conn), serviceTarget: await supportsServiceTarget(target.conn), toolRules: await supportsForemanToolRules(target.conn), variableMove: await supportsVaultFromAgentKeys(target.conn), mcpSignIn: await supportsMcpSignInVault(target.conn), threadNote: await supportsThreadNote(target.conn) }), hubToken },
        ...person,
    }
}
