'use server'

import { compactionTriggerTokensSchema } from '@rerun/contracts'

import { updateAgentConfigAction } from '@/app/api/_actions/agent.actions'
import { agentBoxSupports, saveWhenAgentBoxSupports } from '@/app/api/_services/agent-capability.service'
import { supportsAgentCompaction } from '@/lib/engine/client'
import { refusal, type SuccessResult } from '@/lib/i18n/action-error'

// Whether the box of this coworker keeps a compaction threshold per coworker: the panel offers it only then.
export async function agentSupportsCompactionAction(agentId: string): Promise<boolean> {
    return agentBoxSupports(agentId, supportsAgentCompaction).catch(() => false)
}

// `null` lets the engine pick the compaction threshold automatically.
export async function saveAgentCompactionAction(agentId: string, compactionTriggerTokens: number | null): Promise<SuccessResult> {
    const parsed = compactionTriggerTokensSchema.safeParse(compactionTriggerTokens)
    if (!parsed.success) return { success: false, ...refusal('updateCoworkerFailed') }
    return saveWhenAgentBoxSupports(agentId, supportsAgentCompaction, 'dataNeedsEngineUpdate', () => updateAgentConfigAction(agentId, { compactionTriggerTokens: parsed.data }))
}
