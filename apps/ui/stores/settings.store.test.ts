import { beforeEach, describe, expect, it, vi } from 'vitest'

// The notifications store reads the onboarding funnel, whose store pulls in the board and its client.
vi.mock('@/stores/foreman.store', () => ({ useForemanStore: { getState: () => ({ funnel: 'companion' }) } }))

import { useAccountStore } from './account.store'
import { useNotificationsStore } from './notifications.store'
import { useSettingsStore } from './settings.store'
import { useWorkspaceSettingsStore } from './workspace-settings.store'

const INITIAL = useSettingsStore.getState()

beforeEach(() => {
    useSettingsStore.setState(INITIAL, true)
    useWorkspaceSettingsStore.setState({ panel: null, focus: null })
})

const shown = () => {
    const { open, page, landing } = useSettingsStore.getState()
    return { open, page, landing }
}

describe('the openers of Settings', () => {
    it('opens the side the page belongs to', () => {
        useAccountStore.getState().openAccount('security')
        expect(useSettingsStore.getState().scope).toBe('account')
        useWorkspaceSettingsStore.getState().openWorkspacePanel('members')
        expect(useSettingsStore.getState().scope).toBe('workspace')
        useSettingsStore.getState().openSettings(null, undefined, 'account')
        expect(useSettingsStore.getState()).toMatchObject({ scope: 'account', page: null })
        useSettingsStore.getState().setPage(null)
        expect(useSettingsStore.getState().scope).toBe('account')
    })

    it('opens the account where each of its former tabs now lives', () => {
        useAccountStore.getState().openAccount()
        expect(shown()).toEqual({ open: true, page: 'profile', landing: { section: undefined, signInStart: undefined } })
        useAccountStore.getState().openAccount('sign-in', 'phone')
        expect(shown()).toEqual({ open: true, page: 'profile', landing: { section: 'sign-in', signInStart: 'phone' } })
        useAccountStore.getState().openAccount('delete')
        expect(shown().landing.section).toBe('danger')
        useAccountStore.getState().openAccount('security')
        expect(shown().page).toBe('security')
        for (const tab of ['language', 'display'] as const) {
            useAccountStore.getState().openAccount(tab)
            expect(shown().page).toBe('preferences')
        }
        useAccountStore.getState().openAccount('desktop')
        expect(shown().page).toBe('desktop_app')
    })

    it('opens the notifications on their page, keeping the coworker or the alert asked for', () => {
        useNotificationsStore.getState().openNotifications('agent-1')
        expect(shown().page).toBe('coworker_notifications')
        expect(useNotificationsStore.getState().targetAgentId).toBe('agent-1')
        useNotificationsStore.getState().openAlerts('alert-1')
        expect(shown().page).toBe('alerts')
        expect(useNotificationsStore.getState()).toMatchObject({ targetAgentId: null, alertId: 'alert-1' })
        useNotificationsStore.getState().openNotifications()
        expect(useNotificationsStore.getState().alertId).toBeNull()
    })

    it('counts every request, so one aimed at the page already shown starts it over', () => {
        useWorkspaceSettingsStore.getState().openWorkspacePanel('api_keys')
        const first = useSettingsStore.getState().request
        useWorkspaceSettingsStore.getState().openWorkspacePanel('webhooks')
        expect(shown()).toEqual({ open: true, page: 'webhooks', landing: {} })
        expect(useSettingsStore.getState().request).toBe(first + 1)
        useSettingsStore.getState().setPage('usage')
        expect(useSettingsStore.getState().request).toBe(first + 1)
    })

    it('turns the workspace panels that became pages into those pages, and leaves the others alone', () => {
        useWorkspaceSettingsStore.getState().openWorkspacePanel('workspace')
        expect(shown().page).toBe('general')
        expect(useWorkspaceSettingsStore.getState().panel).toBeNull()
        useWorkspaceSettingsStore.getState().openWorkspacePanel('webhooks')
        expect(shown()).toEqual({ open: true, page: 'webhooks', landing: {} })
        useWorkspaceSettingsStore.getState().setPanel('members')
        expect(shown().page).toBe('members')

        useSettingsStore.getState().setOpen(false)
        useWorkspaceSettingsStore.getState().openWorkspacePanel('vault')
        expect(useWorkspaceSettingsStore.getState().panel).toBe('vault')
        expect(shown().open).toBe(false)
    })
})
