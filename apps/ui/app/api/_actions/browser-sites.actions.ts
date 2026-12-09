'use server'

import { updateAgentConfigAction } from '@/app/api/_actions/agent.actions'
import { resolveAgentTarget } from '@/app/api/_services/chat.service'
import { supportsBrowserAllowedSites, supportsBrowserFreshSession, supportsBrowserKeepConsentBanners } from '@/lib/engine/client'
import { refusal, refusalOf, type SuccessResult } from '@/lib/i18n/action-error'
import { requireCoworkerConfigContext } from '@/lib/workspace/features.server'

export type BrowserSettingsSupport = { allowedSites: boolean; keepConsentBanners: boolean; freshSession: boolean }

export type BrowserSetting = 'browserKeepConsentBanners' | 'browserFreshSession'

const SUPPORT_OF: Record<BrowserSetting, keyof BrowserSettingsSupport> = { browserKeepConsentBanners: 'keepConsentBanners', browserFreshSession: 'freshSession' }

const NOTHING_SUPPORTED: BrowserSettingsSupport = { allowedSites: false, keepConsentBanners: false, freshSession: false }

async function browserSettingsOfBox(agentId: string): Promise<BrowserSettingsSupport> {
    await requireCoworkerConfigContext('view')
    const { conn } = await resolveAgentTarget(agentId)
    const [allowedSites, keepConsentBanners, freshSession] = await Promise.all([supportsBrowserAllowedSites(conn), supportsBrowserKeepConsentBanners(conn), supportsBrowserFreshSession(conn)])
    return { allowedSites, keepConsentBanners, freshSession }
}

// Which settings of its browser the box of this coworker holds to: the panel offers only those.
export async function getBrowserSettingsSupportAction(agentId: string): Promise<BrowserSettingsSupport> {
    return browserSettingsOfBox(agentId).catch(() => NOTHING_SUPPORTED)
}

// An older box drops the list from the PATCH and still answers 200, its browser left open to every site.
export async function updateBrowserAllowedSitesAction(agentId: string, browserAllowedSites: string[]): Promise<SuccessResult> {
    try {
        if (!(await browserSettingsOfBox(agentId)).allowedSites) return { success: false, ...refusal('browserSitesNeedUpdate') }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'updateCoworkerFailed') }
    }
    return updateAgentConfigAction(agentId, { browserAllowedSites })
}

// An older box drops the setting from the PATCH and still answers 200, its browser accepting banners and keeping cookies.
export async function updateBrowserSettingAction(agentId: string, setting: BrowserSetting, value: boolean): Promise<SuccessResult> {
    try {
        if (!(await browserSettingsOfBox(agentId))[SUPPORT_OF[setting]]) return { success: false, ...refusal('browserSettingNeedsUpdate') }
    } catch (err) {
        return { success: false, ...refusalOf(err, 'updateCoworkerFailed') }
    }
    return updateAgentConfigAction(agentId, { [setting]: value })
}
