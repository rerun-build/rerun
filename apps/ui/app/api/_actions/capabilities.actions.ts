'use server'

import { getApproverChoicesAction, type ApproverChoices } from '@/app/api/_actions/approver.actions'
import type { BrowserSettingsSupport } from '@/app/api/_actions/browser-sites.actions'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { getAgent, listAgentTools, requireEngineCapabilities, supportsBrowserAllowedSites, supportsBrowserFreshSession, supportsBrowserKeepConsentBanners, supportsReadOnly, supportsSkillWriting } from '@/lib/engine/client'
import type { EngineAgentDetail, EngineToolFamily } from '@/lib/engine/types'
import { requireCoworkerConfigContext } from '@/lib/workspace/features.server'

export type AgentCapabilities = {
    families: EngineToolFamily[]
    config: EngineAgentDetail['config']
    onChatgptPlan: boolean
    // What the box of this coworker holds it to: an older one drops the setting without a word.
    supports: BrowserSettingsSupport & { readOnly: boolean; skillWriting: boolean }
    approverChoices: ApproverChoices
}

// A busy machine takes more than the ten seconds of the other reads, and the panel has nothing to show without it.
const SLOW_ENGINE_TIMEOUT_MS = 30_000

// Everything the Capabilities panel opens on. It throws when the engine does not answer, where an empty
// list would read as a coworker that can do nothing.
export async function loadCapabilitiesAction(agentId: string): Promise<AgentCapabilities> {
    await requireCoworkerConfigContext('view')
    const { conn, engineAgentId } = await resolveAgentTarget(agentId)
    const [families, detail] = await Promise.all([listAgentTools(conn, engineAgentId, SLOW_ENGINE_TIMEOUT_MS), getAgent(conn, engineAgentId, SLOW_ENGINE_TIMEOUT_MS), requireEngineCapabilities(conn, SLOW_ENGINE_TIMEOUT_MS)])
    if (families.length === 0) throw new Error(`The engine listed no capability for ${engineAgentId}`)
    const [allowedSites, keepConsentBanners, freshSession, readOnly, skillWriting, approverChoices] = await Promise.all([
        supportsBrowserAllowedSites(conn),
        supportsBrowserKeepConsentBanners(conn),
        supportsBrowserFreshSession(conn),
        supportsReadOnly(conn),
        supportsSkillWriting(conn),
        getApproverChoicesAction(agentId),
    ])
    return { families, config: detail.config, onChatgptPlan: detail.resolvedProvider === 'codex', supports: { allowedSites, keepConsentBanners, freshSession, readOnly, skillWriting }, approverChoices }
}
