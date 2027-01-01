// @vitest-environment happy-dom
import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { button, click, container, lastButton, type } from '@/ee/test/console-dom'
import { actions, enterActiveWorkspace, router, toast } from '@/ee/test/console-mocks'
import { detail, held, pick } from '@/ee/test/console-screens'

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

const remove = async () => {
    await pick('Delete workspace', 'More actions for Acme')
    await type('input[aria-label="Acme"]', 'Acme')
    await click(lastButton('Delete'))
}

describe('opening a client', () => {
    it('opens it once, and stays pending while the app comes', async () => {
        await detail()
        const open = button('Open workspace')
        await click(open)
        await click(open)
        expect(actions.openOrganizationWorkspaceAction).toHaveBeenCalledExactlyOnceWith(7)
        expect(enterActiveWorkspace).toHaveBeenCalledExactlyOnceWith(7)
    })

    it('opens it at the address of its organization when this one does not', async () => {
        const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
        actions.openOrganizationWorkspaceAction.mockResolvedValue({ ok: true, url: 'https://nordlys.rerun.work/?workspace=7' })
        await detail()
        await click(button('Open workspace'))
        expect(assign).toHaveBeenCalledExactlyOnceWith('https://nordlys.rerun.work/?workspace=7')
        expect(enterActiveWorkspace).not.toHaveBeenCalled()
        assign.mockRestore()
    })

    it('says it is still opening after five seconds, until it opens', async () => {
        vi.useFakeTimers()
        const opening = held<{ ok: true }>()
        actions.openOrganizationWorkspaceAction.mockReturnValue(opening.promise)
        await detail()
        await click(button('Open workspace'))
        await act(async () => void (await vi.advanceTimersByTimeAsync(4_000)))
        expect(toast.loading).not.toHaveBeenCalled()
        await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)))
        expect(toast.loading).toHaveBeenCalledExactlyOnceWith('Still opening Acme…', { id: 'opening-7' })
        await act(async () => opening.answer({ ok: true }))
        expect(toast.dismiss).toHaveBeenCalledWith('opening-7')
        expect(enterActiveWorkspace).toHaveBeenCalledExactlyOnceWith(7)
    })

    it('stays on one that could not be opened', async () => {
        actions.openOrganizationWorkspaceAction.mockResolvedValue({ ok: false, error: 'x', code: 'organizationSuspended' })
        await detail()
        await click(button('Open workspace'))
        expect(enterActiveWorkspace).not.toHaveBeenCalled()
        expect(toast.error).toHaveBeenCalledTimes(1)
        expect(router.refresh).toHaveBeenCalled()
    })
})

describe('deleting a client', () => {
    it('goes back to the list', async () => {
        await detail()
        actions.loadOrganizationWorkspaceAction.mockClear()
        await remove()
        expect(actions.deleteOrganizationWorkspaceAction).toHaveBeenCalledExactlyOnceWith(7)
        expect(router.push).toHaveBeenCalledWith('/organization/workspaces')
        expect(toast.success).toHaveBeenCalledWith('Acme was deleted')
        expect(actions.loadOrganizationWorkspaceAction).not.toHaveBeenCalled()
    })

    it('loads the console afresh when the tab was on it', async () => {
        const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
        sessionStorage.setItem('rerun:tab-workspace', '7')
        await detail()
        await remove()
        expect(assign).toHaveBeenCalledWith('/organization/workspaces')
        expect(sessionStorage.getItem('rerun:tab-workspace')).toBeNull()
        assign.mockRestore()
    })

    it('stays on one whose machine would not go', async () => {
        actions.deleteOrganizationWorkspaceAction.mockResolvedValue({ ok: false, error: 'x', code: 'workspaceMachineBusy' })
        await detail()
        await remove()
        expect(router.push).not.toHaveBeenCalled()
        expect(toast.error).toHaveBeenCalledTimes(1)
        expect(actions.loadOrganizationWorkspaceAction).toHaveBeenCalled()
        expect(container.textContent).toContain('Acme')
    })
})
