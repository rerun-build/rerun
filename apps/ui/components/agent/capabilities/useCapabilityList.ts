'use client'

import { setAgentApproverAction } from '@/app/api/_actions/approver.actions'
import { updateBrowserAllowedSitesAction, updateBrowserSettingAction } from '@/app/api/_actions/browser-sites.actions'
import type { AgentCapabilities } from '@/app/api/_actions/capabilities.actions'
import { applyCapabilityPresetAction, updateSkillWritingAction } from '@/app/api/_actions/capability-presets.actions'
import { READ_ONLY_NARROWED, SET_ON_ADDONS, capabilityLockedBy, leavesReadOnly, matchingPreset, presetPatch, readOnlyOfferedTo } from '@/components/agent/capability-presets'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { useCanOnAgent } from '@/hooks/useBoxAccess'
import { useAgentPermissionReason } from '@/hooks/useBoxManageReason'
import { capitalize } from '@/lib/data/friendly-columns'
import { ENGINE_SELF_IMPROVEMENT_KEYS } from '@/lib/engine/constants'
import type { EngineToolFamily } from '@/lib/engine/types'
import { WrenchIcon } from '@/lib/icons'
import { useTranslations } from 'next-intl'

import { CAPABILITY_ICONS, isCapabilityFamily } from './capability-icons'
import { isWeighty } from './capability-themes'
import type { CapabilitiesProps, Capability, CapabilitySetting } from './types'
import type { CapabilitiesState } from './useCapabilities'

const SELF_IMPROVEMENT_SETTINGS = ENGINE_SELF_IMPROVEMENT_KEYS.filter(key => key !== 'enabled')

// What the panel shows of a coworker: its capabilities in words, what each can be set to, and the preset
// they add up to.
export function useCapabilityList(agentId: string, data: AgentCapabilities, { pending, save }: Pick<CapabilitiesState, 'pending' | 'save'>): CapabilitiesProps {
    const t = useTranslations('agent.agentPanelTools')
    const credits = useWorkspaceFeature('credits')
    const vault = useWorkspaceFeature('vault')
    const connectApps = useWorkspaceFeature('connectApps')
    const canManage = useCanOnAgent('coworkers.edit', agentId)
    const refusal = useAgentPermissionReason('coworkers.edit', agentId)
    const manageReason = canManage ? undefined : refusal
    const lockedBy = capabilityLockedBy(agentId)
    const { config, supports, approverChoices } = data
    // The engine keeps the logins for whoever may connect apps, which either of these features opens.
    const closed = [...(credits ? [] : ['paidData']), ...(vault || connectApps ? [] : ['logins'])]
    const families = data.families.filter(({ family }) => !closed.includes(family))

    const textOf = ({ family, description }: EngineToolFamily): Pick<Capability, 'icon' | 'label' | 'blurb' | 'help'> => {
        if (!isCapabilityFamily(family)) return { icon: WrenchIcon, label: capitalize(family), blurb: description, help: description }
        const text = family === 'aiProviders' && !credits ? 'aiProvidersNoCredits' : family
        return { icon: CAPABILITY_ICONS[family], label: t(`capabilities.${family}.label`), blurb: t(`capabilities.${text}.blurb`), help: t(`capabilities.${text}.help`) }
    }

    const toggle = (id: string, label: string, checked: boolean, onChange: (checked: boolean) => void): CapabilitySetting => ({ kind: 'switch', id, label, checked, pending: pending.has(id), onChange })

    // The browser and the spending settings are kept the other way round by the engine: on screen, on is
    // what the coworker does.
    const browserSettings = (): CapabilitySetting[] => {
        const saveSites = (sites: string[]) => save('browserAllowedSites', { browserAllowedSites: sites }, () => updateBrowserAllowedSitesAction(agentId, sites))
        const saveOpposite = (setting: 'browserFreshSession' | 'browserKeepConsentBanners') => (on: boolean) => save(setting, { [setting]: !on }, () => updateBrowserSettingAction(agentId, setting, !on))
        return [
            ...(supports.allowedSites ? [{ kind: 'sites' as const, id: 'browserAllowedSites', sites: config.browserAllowedSites, onChange: saveSites }] : []),
            ...(supports.freshSession ? [toggle('browserFreshSession', t('settings.keepCookies'), !config.browserFreshSession, saveOpposite('browserFreshSession'))] : []),
            ...(supports.keepConsentBanners ? [toggle('browserKeepConsentBanners', t('settings.acceptBanners'), !config.browserKeepConsentBanners, saveOpposite('browserKeepConsentBanners'))] : []),
        ]
    }

    // Approvals have someone to be addressed to once a second member reaches the coworker.
    const approverSettings = (): CapabilitySetting[] => {
        const { supported, members } = approverChoices
        const approver = config.approver ?? null
        if (!supported || (members.length < 2 && !approver)) return []
        const choose = (id: string | null) => save('approver', { approver: id === null ? null : { id, name: members.find(member => member.id === id)?.name ?? '' } }, () => setAgentApproverAction(agentId, id))
        return [{ kind: 'approver', id: 'approver', members, value: approver?.id ?? null, stored: approver, onChange: choose }]
    }

    const settingsOf = (family: string): CapabilitySetting[] => {
        if (family === 'browser') return browserSettings()
        if (family === 'requestApproval') return approverSettings()
        if (family === 'paidData') return [toggle('paidDataAlwaysAllow', t('settings.askBeforeSpending'), !config.paidDataAlwaysAllow, ask => save('paidDataAlwaysAllow', { paidDataAlwaysAllow: !ask }))]
        if (family === 'skills' && supports.skillWriting) return [toggle('skillWriting', t('skillWriting.label'), config.skillWriting, on => save('skillWriting', { skillWriting: on }, () => updateSkillWritingAction(agentId, on)))]
        if (family === 'self') return SELF_IMPROVEMENT_SETTINGS.map(key => toggle(key, t(`selfImprovement.${key}.label`), config.selfImprovement[key], on => save(key, { selfImprovement: { [key]: on } })))
        return []
    }

    const switchFamily = (family: string, on: boolean) =>
        save(family, { ...(family === 'self' ? { selfImprovement: { enabled: on } } : { tools: { [family]: on } }), ...(config.readOnly && leavesReadOnly(family, on) ? { readOnly: false } : {}) })

    const capabilityOf = (entry: EngineToolFamily): Capability => {
        const { family } = entry
        // Sound is a ChatGPT app: off the plan, its switch has nothing to turn on.
        const unavailable = family === 'sound' && !data.onChatgptPlan
        const on = !!entry.enabled && !unavailable
        return {
            id: family,
            ...textOf(entry),
            // Self-improvement only rewrites instructions while its soul is its own to edit.
            consequence: isWeighty(family) && (family !== 'self' || config.selfImprovement.allowSoulEdit) ? family : undefined,
            tools: entry.tools,
            on,
            pending: pending.has(family),
            readsOnly: config.readOnly && on && READ_ONLY_NARROWED.includes(family),
            disabledReason: lockedBy(family) ? t('lockedByKind') : unavailable ? t('soundNeedsChatgpt') : manageReason,
            settings: settingsOf(family),
            onChange: value => void switchFamily(family, value),
        }
    }

    return {
        capabilities: families.filter(({ family }) => !SET_ON_ADDONS.includes(family)).map(capabilityOf),
        preset: matchingPreset(families, lockedBy, config),
        presetPending: pending.has('preset'),
        disabledReason: manageReason,
        readOnlyUnavailable: !readOnlyOfferedTo(agentId) ? t('presets.readOnly.notForKind') : supports.readOnly ? undefined : t('presets.readOnly.needsUpdate'),
        onPreset: next => {
            const patch = presetPatch(next, lockedBy)
            void save('preset', patch, () => applyCapabilityPresetAction(agentId, patch))
        },
    }
}
