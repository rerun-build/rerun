'use server'

import { updateAgentConfigAction } from '@/app/api/_actions/agent.actions'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { supportsReadOnly, supportsSkillWriting } from '@/lib/engine/client'
import type { EngineAgentConfigPatch } from '@/lib/engine/types'
import { refusal, refusalOf, type SuccessResult } from '@/lib/i18n/action-error'
import { requireCoworkerConfigContext } from '@/lib/workspace/features.server'

async function boxHolds(agentId: string, supports: typeof supportsReadOnly): Promise<boolean> {
    await requireCoworkerConfigContext('view')
    const { conn } = await resolveAgentTarget(agentId)
    return supports(conn)
}

const boxHoldsReadOnly = (agentId: string): Promise<boolean> => boxHolds(agentId, supportsReadOnly)
const boxHoldsSkillWriting = (agentId: string): Promise<boolean> => boxHolds(agentId, supportsSkillWriting)

// Whether the box of this coworker holds it to `readOnly`: the panel offers the Read only preset only then.
export async function getReadOnlySupportAction(agentId: string): Promise<boolean> {
    return boxHoldsReadOnly(agentId).catch(() => false)
}

// An older box drops `readOnly` from the PATCH and still answers 200, its coworker keeping every tool.
export async function applyCapabilityPresetAction(agentId: string, patch: Pick<EngineAgentConfigPatch, 'tools' | 'selfImprovement' | 'readOnly'>): Promise<SuccessResult> {
    try {
        if (patch.readOnly && !(await boxHoldsReadOnly(agentId))) return { success: false, ...refusal('readOnlyNeedsUpdate') }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'updateCoworkerFailed') }
    }
    return updateAgentConfigAction(agentId, patch)
}

// Whether the box of this coworker holds it to `skillWriting`: the panel offers the switch only then.
export async function getSkillWritingSupportAction(agentId: string): Promise<boolean> {
    return boxHoldsSkillWriting(agentId).catch(() => false)
}

// An older box drops `skillWriting` from the PATCH and still answers 200, its coworker writing its skills.
export async function updateSkillWritingAction(agentId: string, skillWriting: boolean): Promise<SuccessResult> {
    try {
        if (!(await boxHoldsSkillWriting(agentId))) return { success: false, ...refusal('skillWritingNeedsUpdate') }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'updateCoworkerFailed') }
    }
    return updateAgentConfigAction(agentId, { skillWriting })
}
