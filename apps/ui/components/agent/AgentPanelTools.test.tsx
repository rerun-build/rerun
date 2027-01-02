// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TOOL_KEYS, agentConfigSchema } from '@rerun/contracts'

import type { AgentCapabilities } from '@/app/api/_actions/capabilities.actions'
import { TooltipProvider } from '@/components/ui/tooltip'
import { RefusalError } from '@/hooks/useErrorText'
import { useAgentPresetStore } from '@/stores/agent-preset.store'

import { AgentPanelTools } from './AgentPanelTools'

const mocks = vi.hoisted(() => ({
    read: vi.fn(),
    credits: true,
    vault: true,
    connectApps: true,
    can: true,
    toast: vi.fn(),
    updateAgentConfigAction: vi.fn(),
    applyCapabilityPresetAction: vi.fn(),
    updateSkillWritingAction: vi.fn(),
    updateBrowserAllowedSitesAction: vi.fn(),
    updateBrowserSettingAction: vi.fn(),
    setAgentApproverAction: vi.fn(),
}))

vi.mock('@/lib/boot/read-boot-part', () => ({ readBootPartFor: mocks.read }))
vi.mock('@/app/api/_actions/agent.actions', () => ({ updateAgentConfigAction: mocks.updateAgentConfigAction }))
vi.mock('@/app/api/_actions/capability-presets.actions', () => ({ applyCapabilityPresetAction: mocks.applyCapabilityPresetAction, updateSkillWritingAction: mocks.updateSkillWritingAction }))
vi.mock('@/app/api/_actions/browser-sites.actions', () => ({ updateBrowserAllowedSitesAction: mocks.updateBrowserAllowedSitesAction, updateBrowserSettingAction: mocks.updateBrowserSettingAction }))
vi.mock('@/app/api/_actions/approver.actions', () => ({ setAgentApproverAction: mocks.setAgentApproverAction }))
vi.mock('@/hooks/useBoxAccess', () => ({ useCanOnAgent: () => mocks.can }))
vi.mock('@/hooks/useBoxManageReason', () => ({ useAgentPermissionReason: () => 'not allowed' }))
vi.mock('@/components/workspace/workspace-features', () => ({ useWorkspaceFeature: (feature: 'credits' | 'vault' | 'connectApps') => mocks[feature] }))
vi.mock('sonner', () => ({ toast: { error: mocks.toast } }))
vi.mock('next-intl', () => {
    const translators = new Map<string, unknown>()
    const translatorOf = (namespace: string) => {
        const translate = (key: string, values?: { capability?: string }) => [key, values?.capability].filter(Boolean).join(' ')
        translate.has = () => false
        if (!translators.has(namespace)) translators.set(namespace, translate)
        return translators.get(namespace)
    }
    return { useTranslations: translatorOf, useLocale: () => 'en' }
})

const NEW_COWORKER = agentConfigSchema.parse({ name: 'freya' })

function capabilities(change: Partial<AgentCapabilities['config']> = {}, off: string[] = []): AgentCapabilities {
    return {
        families: [...TOOL_KEYS, 'self'].map(family => ({ family, description: '', enabled: family !== 'createAgent' && !off.includes(family), tools: [] })),
        config: { ...NEW_COWORKER, ...change },
        onChatgptPlan: false,
        supports: { allowedSites: true, keepConsentBanners: true, freshSession: true, readOnly: true, skillWriting: true },
        approverChoices: { supported: true, members: [{ id: 'm1', name: 'Alex' }, { id: 'm2', name: 'Sam' }] },
    }
}

let root: Root
let host: HTMLElement

const settle = () => act(async () => void (await vi.advanceTimersByTimeAsync(0)))
async function open(agentId = 'freya') {
    await act(async () => root.render(<TooltipProvider><AgentPanelTools agentId={agentId} /></TooltipProvider>))
    await settle()
}
const gear = (family: string) => host.querySelector<HTMLButtonElement>(`button[aria-label="of capabilities.${family}.label"]`)
const switchOf = (title: string) => {
    const label = [...host.querySelectorAll('label')].find(entry => entry.textContent?.includes(title))
    return label ? host.querySelector<HTMLButtonElement>(`[role="switch"][id="${label.htmlFor}"]`) : null
}
const click = async (element: HTMLElement | null) => {
    if (!element) throw new Error('nothing to click')
    await act(async () => element.click())
    await settle()
}
const preset = (agentId = 'freya') => useAgentPresetStore.getState().presets[agentId]

beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    mocks.credits = true
    mocks.vault = true
    mocks.connectApps = true
    mocks.can = true
    mocks.read.mockReset().mockResolvedValue(capabilities())
    mocks.toast.mockReset()
    for (const write of [mocks.updateAgentConfigAction, mocks.applyCapabilityPresetAction, mocks.updateSkillWritingAction, mocks.updateBrowserAllowedSitesAction, mocks.updateBrowserSettingAction, mocks.setAgentApproverAction]) write.mockReset().mockResolvedValue({ success: true })
    useAgentPresetStore.setState({ presets: {} })
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
})

afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.useRealTimers()
    vi.unstubAllGlobals()
})

describe('the capabilities panel', () => {
    it('saves the settings the engine keeps the other way round', async () => {
        await open()
        await click(gear('browser'))
        await click(gear('paidData'))
        expect(switchOf('settings.keepCookies')?.getAttribute('aria-checked')).toBe('true')

        await click(switchOf('settings.keepCookies'))
        expect(mocks.updateBrowserSettingAction).toHaveBeenLastCalledWith('freya', 'browserFreshSession', true)
        await click(switchOf('settings.acceptBanners'))
        expect(mocks.updateBrowserSettingAction).toHaveBeenLastCalledWith('freya', 'browserKeepConsentBanners', true)
        await click(switchOf('settings.askBeforeSpending'))
        expect(mocks.updateAgentConfigAction).toHaveBeenLastCalledWith('freya', { paidDataAlwaysAllow: true })
        await click(switchOf('settings.askBeforeSpending'))
        expect(mocks.updateAgentConfigAction).toHaveBeenLastCalledWith('freya', { paidDataAlwaysAllow: false })
    })

    it('keeps the help beside a title out of the name of its switch', async () => {
        await open()
        expect(host.querySelector('label button[aria-label="about capabilities.browser.label"]')).not.toBeNull()
        const named = switchOf('capabilities.browser.label')?.getAttribute('aria-labelledby')
        expect(host.querySelector(`[id="${named}"]`)?.innerHTML).toBe('capabilities.browser.label')
    })

    it('says Custom as soon as a setting moves', async () => {
        await open()
        expect(preset()).toBe('full')
        await click(gear('skills'))
        await click(switchOf('skillWriting.label'))
        expect(mocks.updateSkillWritingAction).toHaveBeenCalledWith('freya', false)
        expect(preset()).toBeNull()
    })

    it('warns that a coworker can rewrite its instructions only while it may', async () => {
        await open()
        expect(host.textContent).not.toContain('capabilities.self.blurb')
        await click(gear('self'))
        await click(switchOf('selfImprovement.allowSoulEdit.label'))
        expect(host.textContent).toContain('capabilities.self.blurb')
    })

    it('never says it of the Chief of Staff, whose soul is the engine\'s', async () => {
        mocks.read.mockResolvedValue(capabilities({ selfImprovement: { ...NEW_COWORKER.selfImprovement, allowToolInstall: false, allowSoulEdit: false } }))
        await open('foreman')
        expect(host.textContent).toContain('capabilities.self.blurb')
    })

    it('shows the gear of a capability that is on, supported and has something to set', async () => {
        mocks.read.mockResolvedValue({ ...capabilities({}, ['self']), supports: { allowedSites: false, keepConsentBanners: false, freshSession: false, readOnly: true, skillWriting: true } })
        await open()
        expect(gear('skills')).not.toBeNull()
        expect(gear('requestApproval')).not.toBeNull()
        expect(gear('self')).toBeNull()
        expect(gear('browser')).toBeNull()
        expect(gear('web')).toBeNull()
    })

    it('puts the switch back and says so when the save fails', async () => {
        mocks.updateAgentConfigAction.mockResolvedValue({ success: false })
        await open()
        await click(switchOf('capabilities.web.label'))
        expect(mocks.updateAgentConfigAction).toHaveBeenCalledWith('freya', { tools: { web: false } })
        expect(mocks.toast).toHaveBeenCalledWith('updateFailed')
        expect(switchOf('capabilities.web.label')?.getAttribute('aria-checked')).toBe('true')
        expect(preset()).toBe('full')
    })

    it('leaves read only when a capability it holds off is turned on', async () => {
        mocks.read.mockResolvedValue(capabilities({ readOnly: true }, ['shell']))
        await open()
        await click(switchOf('capabilities.shell.label'))
        expect(mocks.updateAgentConfigAction).toHaveBeenCalledWith('freya', { tools: { shell: true }, readOnly: false })
    })

    it('offers the accounts on sites on, and not at all to a client who may neither connect apps nor open the Vault', async () => {
        mocks.read.mockResolvedValue(capabilities())
        await open()
        expect(switchOf('capabilities.logins.label')?.getAttribute('aria-checked')).toBe('true')
        await click(switchOf('capabilities.logins.label'))
        expect(mocks.updateAgentConfigAction).toHaveBeenCalledWith('freya', { tools: { logins: false } })

        mocks.vault = false
        await open('odin')
        expect(switchOf('capabilities.logins.label')).not.toBeNull()

        mocks.connectApps = false
        await open('thor')
        expect(switchOf('capabilities.logins.label')).toBeNull()
    })

    it('says nothing of the credits to a workspace without them', async () => {
        mocks.credits = false
        mocks.read.mockResolvedValue(capabilities({ paidDataAlwaysAllow: true }))
        await open()
        expect(switchOf('capabilities.paidData.label')).toBeNull()
        expect(switchOf('capabilities.logins.label')).not.toBeNull()
        expect(host.textContent).toContain('capabilities.aiProvidersNoCredits.blurb')
        expect(preset()).toBe('full')
    })

    it('locks everything for who may not manage the coworker', async () => {
        mocks.can = false
        await open()
        expect([...host.querySelectorAll<HTMLButtonElement>('[role="switch"]')].every(entry => entry.disabled)).toBe(true)
    })

    it('waits for a machine that restarts, without an error', async () => {
        mocks.read.mockRejectedValueOnce(new Error('unreachable'))
        await open()
        expect(host.querySelector('[role="alert"]')).toBeNull()
        await act(async () => void (await vi.advanceTimersByTimeAsync(2_000)))
        expect(switchOf('capabilities.web.label')).not.toBeNull()
    })

    it('says the machine does not answer after thirty seconds, then reads again on Retry', async () => {
        mocks.read.mockRejectedValue(new Error('unreachable'))
        await open()
        await act(async () => void (await vi.advanceTimersByTimeAsync(31_000)))
        const retry = host.querySelector<HTMLButtonElement>('[role="alert"] button')
        mocks.read.mockResolvedValue(capabilities())
        await click(retry)
        expect(switchOf('capabilities.web.label')).not.toBeNull()
    })

    it('shows a refusal at once', async () => {
        mocks.read.mockRejectedValue(new RefusalError({ code: 'adminOnly' }))
        await open()
        expect(host.querySelector('[role="alert"]')).not.toBeNull()
        expect(mocks.read).toHaveBeenCalledTimes(1)
    })
})
