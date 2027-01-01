// @vitest-environment happy-dom
import { DEFAULT_WORKSPACE_SETTINGS, FULL_ACCESS, WORKSPACE_ACCESS_PRESETS, type AccessProfile } from '@rerun/contracts'
import { act } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { ConsoleAccess } from '@/ee/services/organization-access-profiles.service'
import { button, click, container, lastButton, submit, type } from '@/ee/test/console-dom'
import { accessActions, toast } from '@/ee/test/console-mocks'
import { type Console, inConsole, overview, pick, workspace } from '@/ee/test/console-screens'

import { WriteGuardProvider } from '../frame/WriteGuard'
import { AccessScreen } from './AccessScreen'

vi.mock('@/ee/actions/organization-access.actions', async () => (await import('@/ee/test/console-mocks')).accessActions)
vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('@/ee/actions/organization-replays.actions', async () => (await import('@/ee/test/console-mocks')).replayActions)
vi.mock('@/ee/actions/organization-ai-data.actions', async () => (await import('@/ee/test/console-mocks')).aiDataActions)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), BILLING_ENABLED: true }))
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
// The app's logo reads the services catalog, which the console's screens do not need here.
vi.mock('@/components/apps/PaidAppViews', () => ({ AppIcon: () => null }))
vi.mock('@/lib/workspace/workspace-switch', async () => (await import('@/ee/test/console-mocks')).workspaceSwitch)

const STANDARD: AccessProfile = { id: 'standard', name: 'Standard', isDefault: true, settings: { features: { ...WORKSPACE_ACCESS_PRESETS.standard, chiefOfStaff: false } }, workspaceIds: [7] }
const CLINICS: AccessProfile = { id: 'clinics', name: 'Clinics', isDefault: false, settings: { features: { ...WORKSPACE_ACCESS_PRESETS.useOnly, chiefOfStaff: true, credits: false } }, workspaceIds: [] }
const ACCESS: ConsoleAccess = { profiles: [STANDARD, CLINICS], custom: [{ workspaceId: 8, features: FULL_ACCESS }] }
const CLIENTS = [workspace(), workspace({ id: 8, name: 'Globex' })]

const all = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)]
const profile = (name: string) => all('[role="tab"]').find(tab => tab.textContent?.includes(name))!
const toggle = (name: string) => all('[role="switch"]').find(control => document.getElementById(control.getAttribute('aria-labelledby') ?? '')?.textContent === name)!
const radio = (name: string) => all('[role="radio"]').find(option => option.getAttribute('aria-label') === name)!
const saved = () => accessActions.updateAccessProfileAction.mock.calls.at(-1)

describe('AccessScreen', () => {
    beforeEach(() => {
        accessActions.listAccessProfilesAction.mockResolvedValue({ ok: true, ...ACCESS })
    })

    const show = (options: Console = {}, access = ACCESS) =>
        inConsole(
            <WriteGuardProvider>
                <AccessScreen initial={access} />
            </WriteGuardProvider>,
            { shown: overview(CLIENTS), ...options },
        )

    it('saves the switches of a profile together, once asked', async () => {
        await show()
        await click(profile('Standard'))
        await click(toggle('Brain'))
        await click(toggle('Credits'))
        expect(container.textContent).toContain('No Brain. Files sent in a chat still open.')
        expect(accessActions.updateAccessProfileAction).not.toHaveBeenCalled()
        await click(button('Save'))
        expect(accessActions.updateAccessProfileAction).toHaveBeenCalledExactlyOnceWith('standard', { settings: { features: { ...STANDARD.settings.features, brain: false, credits: false } } })
        expect(toast.success).toHaveBeenCalledWith('Standard saved for 1 client.')
    })

    it('keeps a switch another Admin changed while a draft was open', async () => {
        await show()
        await click(profile('Standard'))
        await click(toggle('Brain'))
        const elsewhere = { ...STANDARD, settings: { features: { ...STANDARD.settings.features, vault: false } } }
        accessActions.listAccessProfilesAction.mockResolvedValue({ ok: true, ...ACCESS, profiles: [elsewhere, CLINICS] })
        vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60_000 })
        await act(async () => void window.dispatchEvent(new Event('focus')))
        await click(button('Save'))
        expect(saved()).toEqual(['standard', { settings: { features: { ...STANDARD.settings.features, brain: false, vault: false } } }])
    })

    it('leaves the Chief of Staff and Credits alone when a starting point is picked', async () => {
        await show()
        await click(profile('Clinics'))
        await click(radio('Full access'))
        await click(button('Save'))
        expect(saved()).toEqual(['clinics', { settings: { features: { ...FULL_ACCESS, chiefOfStaff: true, credits: false } } }])
    })

    it('lights up a mix of its own once the switches match no starting point', async () => {
        await show()
        await click(profile('Standard'))
        expect(radio('Standard').getAttribute('aria-checked')).toBe('true')
        await click(toggle('Vault'))
        expect(radio('Your own mix').getAttribute('aria-checked')).toBe('true')
    })

    it('says what clients lose before it moves them', async () => {
        await show()
        await click(profile('Clinics'))
        await click(button('Choose clients'))
        await click(all('[role="checkbox"]').find(box => box.getAttribute('aria-label') === 'Globex')!)
        expect(document.body.textContent).toContain('This turns off Billing')
        await submit()
        expect(accessActions.assignAccessProfileAction).toHaveBeenCalledExactlyOnceWith('clinics', [8])
        expect(toast.success).toHaveBeenCalledWith('1 client moved to Clinics.')
    })

    it('ticks a client from its whole row, once', async () => {
        await show()
        await click(profile('Clinics'))
        await click(button('Choose clients'))
        const box = () => all('[role="checkbox"]').find(node => node.getAttribute('aria-label') === 'Globex')!
        await click(box().closest('[role="button"]')!)
        expect(box().getAttribute('aria-checked')).toBe('true')
        await click(box().closest('[role="button"]')!)
        expect(box().getAttribute('aria-checked')).toBe('false')
    })

    it('lists the clients that keep settings of their own', async () => {
        await show()
        expect(container.textContent).toContain('They keep their own settings until you put them on a profile.')
        expect(container.querySelector('a[href="/organization/workspaces/8"]')?.textContent).toContain('Globex')
        expect(container.querySelector('a[href="/organization/workspaces/7"]')).toBeNull()
    })

    it('refuses to delete a profile with clients on it, and asks before the others', async () => {
        const access = { ...ACCESS, profiles: [STANDARD, CLINICS, { ...CLINICS, id: 'shops', name: 'Shops', workspaceIds: [8] }] }
        accessActions.listAccessProfilesAction.mockResolvedValue({ ok: true, ...access })
        await show({}, access)
        await click(profile('Shops'))
        await pick('Delete', 'Actions for Shops')
        expect(toast.error).toHaveBeenCalledWith('Move its clients first.')
        await click(profile('Clinics'))
        await pick('Delete', 'Actions for Clinics')
        expect(accessActions.deleteAccessProfileAction).not.toHaveBeenCalled()
        await click(lastButton('Delete'))
        expect(accessActions.deleteAccessProfileAction).toHaveBeenCalledExactlyOnceWith('clinics')
    })

    it('creates a profile from a starting point, without a Chief of Staff', async () => {
        accessActions.createAccessProfileAction.mockResolvedValue({ ok: true, profile: { ...CLINICS, id: 'new', name: 'Shops' } })
        await show()
        await click(button('New profile'))
        await type('#access-profile-name', '  Shops ')
        await submit()
        expect(accessActions.createAccessProfileAction).toHaveBeenCalledExactlyOnceWith({ name: 'Shops', settings: { features: { ...WORKSPACE_ACCESS_PRESETS.standard, chiefOfStaff: DEFAULT_WORKSPACE_SETTINGS.features.chiefOfStaff } } })
    })

    it('duplicates, renames and makes default from the menu', async () => {
        accessActions.createAccessProfileAction.mockResolvedValue({ ok: true, profile: { ...CLINICS, id: 'copy', name: 'Clinics copy' } })
        await show()
        await click(profile('Clinics'))
        await pick('Rename', 'Actions for Clinics')
        await type('#access-profile-name', 'Health')
        await submit()
        expect(accessActions.updateAccessProfileAction).toHaveBeenLastCalledWith('clinics', { name: 'Health' })
        await pick('Make default', 'Actions for Clinics')
        expect(accessActions.updateAccessProfileAction).toHaveBeenLastCalledWith('clinics', { isDefault: true })
        await pick('Duplicate', 'Actions for Clinics')
        expect(accessActions.createAccessProfileAction).toHaveBeenCalledExactlyOnceWith({ name: 'Clinics copy', settings: CLINICS.settings })
    })

    it('lets a member of the team edit', async () => {
        await show({ role: 'admin' })
        await click(profile('Standard'))
        await click(toggle('Brain'))
        expect(button('Save')).toBeTruthy()
    })

    it('says why nothing moves while the organization is suspended', async () => {
        await show({ suspended: true })
        await click(profile('Standard'))
        await click(toggle('Brain'))
        expect(toggle('Brain').getAttribute('aria-checked')).toBe('true')
        expect(document.body.textContent).toContain('suspended')
    })
})
