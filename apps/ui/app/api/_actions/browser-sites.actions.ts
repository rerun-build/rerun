'use server'

import { updateAgentConfigAction } from '@/app/api/_actions/agent.actions'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { supportsBrowserAllowedSites } from '@/lib/engine/client'
import { refusal, refusalOf, type SuccessResult } from '@/lib/i18n/action-error'
import { requireCoworkerConfigContext } from '@/lib/workspace/features.server'

async function boxHoldsBrowserToSites(agentId: string): Promise<boolean> {
    await requireCoworkerConfigContext('view')
    const { conn } = await resolveAgentTarget(agentId)
    return supportsBrowserAllowedSites(conn)
}

// Whether the box of this coworker holds its browser to a list of sites: the panel offers the list only then.
export async function getBrowserAllowedSitesSupportAction(agentId: string): Promise<boolean> {
    return boxHoldsBrowserToSites(agentId).catch(() => false)
}

// An older box drops the list from the PATCH and still answers 200, its browser left open to every site.
export async function updateBrowserAllowedSitesAction(agentId: string, browserAllowedSites: string[]): Promise<SuccessResult> {
    try {
        if (!(await boxHoldsBrowserToSites(agentId))) return { success: false, ...refusal('browserSitesNeedUpdate') }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'updateCoworkerFailed') }
    }
    return updateAgentConfigAction(agentId, { browserAllowedSites })
}
