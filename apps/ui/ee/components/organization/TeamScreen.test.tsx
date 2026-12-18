// @vitest-environment happy-dom
import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { button, click, container, lastButton, submit, type } from '@/ee/test/console-dom'
import { actions, router } from '@/ee/test/console-mocks'
import { type Console, held, inConsole, LEA, team } from '@/ee/test/console-screens'

import { TeamScreen } from './TeamScreen'

vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('@/ee/actions/organization-replays.actions', async () => (await import('@/ee/test/console-mocks')).replayActions)
vi.mock('@/ee/actions/organization-ai-data.actions', async () => (await import('@/ee/test/console-mocks')).aiDataActions)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), BILLING_ENABLED: true }))
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
// The app's logo reads the services catalog, which the console's screens do not need here.
vi.mock('@/components/apps/PaidAppViews', () => ({ AppIcon: () => null }))
vi.mock('@/lib/workspace/workspace-switch', async () => (await import('@/ee/test/console-mocks')).workspaceSwitch)

describe('TeamScreen', () => {
    const render = (options?: Console) => inConsole(<TeamScreen initial={team()} />, options)

    it('takes someone off at once, and puts them back when refused', async () => {
        const removal = held<unknown>()
        actions.removeOrganizationTeamMemberAction.mockReturnValue(removal.promise)
        await render()
        await click(button('Remove Lea'))
        await click(lastButton('Remove'))
        expect(actions.removeOrganizationTeamMemberAction).toHaveBeenCalledWith(LEA)
        expect(container.textContent).not.toContain('lea@nordlys.test')
        await act(async () => removal.answer({ ok: false, error: 'x', code: 'organizationOwnerOnly' }))
        expect(container.textContent).toContain('lea@nordlys.test')
        expect(router.refresh).toHaveBeenCalled()
    })

    it('hands over the link of an invitation, and shows it in the list', async () => {
        actions.inviteOrganizationTeamMemberAction.mockResolvedValue({ ok: true, inviteUrl: 'https://app.test/organization/invite/tok' })
        actions.listOrganizationTeamAction.mockResolvedValue({ ok: true, ...team(), invitations: [{ id: 'i', email: 'new@nordlys.test', role: 'admin', createdAt: '', expiresAt: '' }] })
        await render()
        await type('#invite-email', 'new@nordlys.test')
        await submit()
        expect(document.body.textContent).toContain('https://app.test/organization/invite/tok')
        expect(container.textContent).toContain('new@nordlys.test')
    })

    it('is an owner’s to change', async () => {
        await render({ role: 'admin' })
        for (const name of ['Invite', 'Remove Lea', 'Role of Lea']) expect(button(name).disabled, name).toBe(true)
    })
})
