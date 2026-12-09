import 'server-only'

import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import type { EngineConnection } from '@/lib/engine/types'
import { refusal, refusalOf, type ErrorCode, type SuccessResult } from '@/lib/i18n/action-error'
import { requireCoworkerConfigContext } from '@/lib/workspace/features.server'

type CapabilityCheck = (conn: EngineConnection) => Promise<boolean>

// Whether the box of this coworker keeps a setting of its config that an older engine does not know.
export async function agentBoxSupports(agentId: string, check: CapabilityCheck): Promise<boolean> {
    await requireCoworkerConfigContext('view')
    const { conn } = await resolveAgentTarget(agentId)
    return check(conn)
}

// An older box drops a field it does not know from the PATCH and still answers 200: refused with
// `needsUpdate` before the save rather than lost after it.
export async function saveWhenAgentBoxSupports(agentId: string, check: CapabilityCheck, needsUpdate: ErrorCode, save: () => Promise<SuccessResult>): Promise<SuccessResult> {
    try {
        if (!(await agentBoxSupports(agentId, check))) return { success: false, ...refusal(needsUpdate) }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'updateCoworkerFailed') }
    }
    return save()
}
