// @vitest-environment happy-dom
import { WORKSPACE_ACCESS_PRESETS, type AccessProfile, type AiProfile } from '@rerun/contracts'
import type { ReactNode } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { button, buttons, click, container, menu, submit, type } from '@/ee/test/console-dom'
import { accessActions, actions, aiDataActions, aiProfileActions, hubReads, replayActions, toast } from '@/ee/test/console-mocks'
import { clientReads, type Console, hubAnswers, inConsole, overview, REFUSED, workspace } from '@/ee/test/console-screens'

import { WriteGuardProvider } from '../frame/WriteGuard'
import { ClientAccess } from './ClientAccess'
import { ClientModels } from './ClientModels'
import { ClientPrivacy } from './ClientPrivacy'
import { ClientProApps } from './ClientProApps'
import { ClientReplays } from './ClientReplays'

vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('@/ee/actions/organization-access.actions', async () => (await import('@/ee/test/console-mocks')).accessActions)
vi.mock('@/ee/actions/organization-ai-data.actions', async () => (await import('@/ee/test/console-mocks')).aiDataActions)
vi.mock('@/ee/actions/organization-ai-profiles.actions', async () => (await import('@/ee/test/console-mocks')).aiProfileActions)
vi.mock('@/ee/actions/organization-billing.actions', async () => (await import('@/ee/test/console-mocks')).billingActions)
vi.mock('@/ee/actions/organization-replays.actions', async () => (await import('@/ee/test/console-mocks')).replayActions)
vi.mock('@/ee/actions/organization-start.actions', async () => (await import('@/ee/test/console-mocks')).startActions)
vi.mock('@/ee/actions/organization-templates.actions', async () => (await import('@/ee/test/console-mocks')).templateActions)
vi.mock('@/lib/reads/read-from-hub', async () => (await import('@/ee/test/console-mocks')).hubReads)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), BILLING_ENABLED: true }))
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
// The app's logo reads the services catalog, which the console's screens do not need here.
vi.mock('@/components/apps/PaidAppViews', () => ({ AppIcon: () => null }))
vi.mock('@/lib/workspace/workspace-switch', async () => (await import('@/ee/test/console-mocks')).workspaceSwitch)

const show = (section: ReactNode, options: Console = {}) => inConsole(<WriteGuardProvider>{section}</WriteGuardProvider>, { shown: overview([workspace(), workspace({ id: 8, name: 'Globex' })]), ...options })

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
const toggle = (name: string) => all('[role="switch"]').find(control => document.getElementById(control.getAttribute('aria-labelledby') ?? '')?.textContent === name)!
const isChecked = (name: string) => toggle(name).getAttribute('aria-checked') === 'true'
const choose = async (list: string, name: string) => {
    await menu(list)
    await click(all('[role="option"]').find(option => option.textContent?.startsWith(name))!)
}
const ADMIN_ONLY = 'Only an admin can do this'

describe('a section of the page', () => {
    it('says it could not be read, and reads again when asked', async () => {
        hubReads.readFromHub.mockRejectedValueOnce(new Error('offline'))
        await show(<ClientReplays workspaceId={7} />)
        expect(all('[role="switch"]')).toEqual([])
        await click(button('Try again'))
        expect(isChecked('Record what its people do in the app')).toBe(true)
    })

    it('keeps its place while it is read', async () => {
        hubReads.readFromHub.mockReturnValue(new Promise(() => {}))
        await show(<ClientReplays workspaceId={7} />)
        expect(container.textContent).toContain('Session replays')
        expect(container.querySelector('[data-slot="skeleton"]')).not.toBeNull()
    })
})

describe('session replays', () => {
    const record = 'Record what its people do in the app'

    it('stops the recording at once', async () => {
        await show(<ClientReplays workspaceId={7} />)
        await click(toggle(record))
        expect(replayActions.saveWorkspaceReplaysAction).toHaveBeenCalledExactlyOnceWith(7, false)
        expect(isChecked(record)).toBe(false)
        expect(container.textContent).toContain('Their screen isn’t recorded')
    })

    it('puts the switch back and says why when it is refused', async () => {
        replayActions.saveWorkspaceReplaysAction.mockResolvedValue({ ok: false, error: 'x', code: 'notAuthorized' })
        await show(<ClientReplays workspaceId={7} />)
        await click(toggle(record))
        expect(isChecked(record)).toBe(true)
        expect(toast.error).toHaveBeenCalledExactlyOnceWith('Not authorized')
    })
})

describe('access', () => {
    const [STANDARD] = clientReads().clientAccess.profiles
    const CLINICS: AccessProfile = { id: 'clinics', name: 'Clinics', isDefault: false, settings: { features: WORKSPACE_ACCESS_PRESETS.useOnly }, workspaceIds: [8] }
    const brain = () => document.querySelector<HTMLElement>('#client-access-brain')!

    it('names its profile and the other clients on it', async () => {
        hubAnswers({ clientAccess: { profiles: [{ ...STANDARD, workspaceIds: [7, 8] }, CLINICS], own: null } })
        await show(<ClientAccess workspaceId={7} />)
        expect(container.textContent).toContain('Standard profile · also used by Globex')
    })

    it('leaves its profile once one thing changes, and is back on it when that thing is set back', async () => {
        await show(<ClientAccess workspaceId={7} />)
        await click(brain())
        expect(actions.saveWorkspaceAccessAction).toHaveBeenCalledExactlyOnceWith(7, { features: { ...STANDARD.settings.features, brain: false } })
        expect(container.textContent).toContain('Custom · changed for this client only')
        await click(brain())
        expect(accessActions.assignAccessProfileAction).toHaveBeenCalledExactlyOnceWith('standard', [7])
        expect(container.textContent).toContain('Standard profile · only this client uses it')
    })

    it('moves to another profile', async () => {
        hubAnswers({ clientAccess: { profiles: [STANDARD, CLINICS], own: null } })
        await show(<ClientAccess workspaceId={7} />)
        await choose('Profile for Access', 'Clinics')
        expect(accessActions.assignAccessProfileAction).toHaveBeenCalledExactlyOnceWith('clinics', [7])
        expect(container.textContent).toContain('Clinics profile · also used by Globex')
        expect(brain().getAttribute('aria-checked')).toBe('false')
    })

    it('stays as it was when the change is refused', async () => {
        actions.saveWorkspaceAccessAction.mockResolvedValue(REFUSED)
        await show(<ClientAccess workspaceId={7} />)
        await click(brain())
        expect(brain().getAttribute('aria-checked')).toBe('true')
        expect(toast.error).toHaveBeenCalledTimes(1)
    })
})

describe('AI models', () => {
    const models = clientReads().clientModels
    const LIGHT: AiProfile = { id: 'light', name: 'Light', isDefault: false, levels: models.profiles[0].levels.slice(0, 1), workspaceIds: [] }
    const section = <ClientModels workspaceId={7} clientName="Acme" trial={false} />
    const both = { ...models, profiles: [...models.profiles, LIGHT] }

    it('moves to another profile', async () => {
        hubAnswers({ clientModels: both })
        await show(section)
        await choose('Profile for AI models', 'Light')
        expect(aiProfileActions.assignAiProfileAction).toHaveBeenCalledExactlyOnceWith('light', [7])
    })

    it('asks before a profile takes its own models and key away', async () => {
        hubAnswers({ clientModels: { ...both, profiles: both.profiles.map(profile => ({ ...profile, workspaceIds: [] })), own: { ...models.own, keyHint: 'aaaa', onKey: true } } })
        await show(section)
        expect(container.textContent).toContain('Key ending in aaaa')
        await choose('Profile for AI models', 'Light')
        expect(document.body.textContent).toContain('Put Acme on Light?')
        expect(aiProfileActions.assignAiProfileAction).not.toHaveBeenCalled()
        await click(button('Use this profile'))
        expect(aiProfileActions.assignAiProfileAction).toHaveBeenCalledExactlyOnceWith('light', [7])
    })

    it('gives it models of its own, saved together', async () => {
        actions.saveWorkspaceModelsAction.mockImplementation(async (_: number, { settings }: { settings: object }) => ({ ok: true, models: { ...models.own, settings } }))
        await show(section)
        await click(toggle('Its own models'))
        await click(all('[role="checkbox"]').find(box => box.getAttribute('aria-label') === 'Allow Smart')!)
        expect(container.textContent).toContain('2 of 3 allowed')
        expect(actions.saveWorkspaceModelsAction).not.toHaveBeenCalled()
        await click(button('Save'))
        const [fast, balanced] = models.own.catalog.map(({ id }) => id)
        expect(actions.saveWorkspaceModelsAction).toHaveBeenCalledExactlyOnceWith(7, { settings: { allowed: [fast, balanced], defaultModel: balanced, monthlyCapUsd: null } })
    })

    it('takes a key of its own', async () => {
        actions.saveWorkspaceModelsAction.mockResolvedValue({ ok: true, models: { ...models.own, keyHint: 'bbbb', onKey: true } })
        await show(section)
        await click(button('Add a key'))
        await type('#model-key-workspace', ' sk-or-v1-bbbb ')
        await submit()
        expect(actions.saveWorkspaceModelsAction).toHaveBeenCalledExactlyOnceWith(7, { key: 'sk-or-v1-bbbb' })
    })

    it('leaves them to an admin', async () => {
        await show(section, { role: 'admin' })
        await click(toggle('Its own models'))
        expect(isChecked('Its own models')).toBe(false)
        expect(document.body.textContent).toContain(ADMIN_ONLY)
    })
})

describe('privacy', () => {
    it('leaves the defaults of the organization for a choice of its own, and comes back to them', async () => {
        const { settings } = clientReads().clientAiData
        await show(<ClientPrivacy workspaceId={7} />)
        await click(toggle('Use your defaults'))
        expect(aiDataActions.saveWorkspaceAiDataAction).toHaveBeenCalledExactlyOnceWith(7, settings)
        expect(isChecked('Use your defaults')).toBe(false)

        aiDataActions.saveWorkspaceAiDataAction.mockResolvedValue({ ok: true, aiData: { followsDefaults: true, settings: { ...settings, region: 'eu' } } })
        await click(toggle('Use your defaults'))
        expect(aiDataActions.saveWorkspaceAiDataAction).toHaveBeenLastCalledWith(7, null)
        expect(container.textContent).toContain('Its conversations stay with AI providers in Europe')
    })
})

describe('Pro apps', () => {
    it('prices each app on its own row, totals the month, and saves it once', async () => {
        const { apps, manual } = clientReads().clientProApps
        actions.saveWorkspaceProAppsAction.mockResolvedValue({ ok: true, proApps: { apps: apps.map(app => ({ ...app, slots: 1 })), manual } })
        await show(<ClientProApps workspaceId={7} />)
        expect(container.textContent).toContain('$9 per account per month')
        await click(button('One more account for LinkedIn Pro'))
        await click(button('One more account for WhatsApp Pro'))
        expect(container.textContent).toContain('$18 per month')
        await click(button('Save'))
        expect(actions.saveWorkspaceProAppsAction).toHaveBeenCalledExactlyOnceWith(7, { whatsapp: 1, linkedin: 1 }, expect.any(String), false)
        expect(buttons().some(candidate => candidate.textContent === 'Save')).toBe(false)
    })

    it('leaves them to an admin, who pays for them', async () => {
        await show(<ClientProApps workspaceId={7} />, { role: 'admin' })
        await click(button('One more account for WhatsApp Pro'))
        expect(document.body.textContent).toContain(ADMIN_ONLY)
        expect(container.textContent).not.toContain('$9 per month')
    })
})
