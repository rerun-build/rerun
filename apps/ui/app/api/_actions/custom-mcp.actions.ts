'use server'

import { readOrNothing } from '@/app/api/_services/read-or-nothing'
import { listAgentConnectors, removeCustomMcpServer } from '@/app/api/_services/custom-mcp.service'
import type { CustomMcpServer, InstalledService } from '@/lib/services/types'
import { refusalOf, type SuccessResult } from '@/lib/i18n/action-error'
import { requireFeatureContext } from '@/lib/workspace/features.server'

export async function listAgentConnectorsAction(agentId: string): Promise<{ services: InstalledService[]; custom: CustomMcpServer[] }> {
    return readOrNothing(() => listAgentConnectors(agentId), { services: [], custom: [] })
}

export async function removeCustomMcpServerAction(agentId: string, name: string): Promise<SuccessResult> {
    try {
        await requireFeatureContext('connectApps')
        await removeCustomMcpServer(agentId, name)
        return { success: true }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'removeServerFailed') }
    }
}
