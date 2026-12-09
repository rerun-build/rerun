'use server'

import { updateAgentConfigAction } from '@/app/api/_actions/agent.actions'
import { agentBoxSupports, saveWhenAgentBoxSupports } from '@/app/api/_services/agent-capability.service'
import { supportsAgentBackups } from '@/lib/engine/client'
import type { BoxDefault } from '@/lib/engine/types'
import type { SuccessResult } from '@/lib/i18n/action-error'

// Whether the box of this coworker keeps a backup chain per coworker: the panel offers one only then.
export async function getAgentBackupsSupportAction(agentId: string): Promise<boolean> {
    return agentBoxSupports(agentId, supportsAgentBackups).catch(() => false)
}

// `null` follows the workspace chain again.
export async function updateAgentBackupsAction(agentId: string, backups: BoxDefault[] | null): Promise<SuccessResult> {
    return saveWhenAgentBoxSupports(agentId, supportsAgentBackups, 'backupsNeedUpdate', () => updateAgentConfigAction(agentId, { backups }))
}
