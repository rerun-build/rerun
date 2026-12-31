import { agentConfigSchema } from '@rerun/contracts'

import { updateAgentConfigAction } from '@/app/api/_actions/agent.actions'
import { setAgentApproverAction } from '@/app/api/_actions/approver.actions'
import { updateBrowserAllowedSitesAction, updateBrowserSettingAction } from '@/app/api/_actions/browser-sites.actions'
import { applyCapabilityPresetAction, updateSkillWritingAction } from '@/app/api/_actions/capability-presets.actions'
import type { BootParts } from '@/app/api/bootstrap/parts'
import { switchesOf } from '@/components/agent/capability-presets'
import { answering, type DemoBackend } from '@/lib/demo/backend'

// Every coworker of Northwind has the capabilities of a new one, on a machine up to date.
const CONFIG = agentConfigSchema.parse({ name: 'northwind' })

const CAPABILITIES: BootParts['agentCapabilities'] = {
    families: switchesOf(CONFIG).map(entry => ({ ...entry, description: '', tools: [] })),
    config: CONFIG,
    onChatgptPlan: false,
    supports: { allowedSites: true, keepConsentBanners: true, freshSession: true, readOnly: true, skillWriting: true },
    approverChoices: { supported: false, members: [] },
}

export const CAPABILITIES_BOOT = {
    agentCapabilities: () => CAPABILITIES,
} satisfies Partial<{ [K in keyof BootParts]: () => BootParts[K] }>

const SAVED = { success: true }

export const CAPABILITIES_ACTIONS: DemoBackend['actions'] = [
    answering(updateAgentConfigAction, () => SAVED),
    answering(applyCapabilityPresetAction, () => SAVED),
    answering(updateSkillWritingAction, () => SAVED),
    answering(updateBrowserAllowedSitesAction, () => SAVED),
    answering(updateBrowserSettingAction, () => SAVED),
    answering(setAgentApproverAction, () => SAVED),
]
