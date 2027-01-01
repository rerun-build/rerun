// @vitest-environment happy-dom
import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { button, buttons, click, container, lastButton, submit, type } from '@/ee/test/console-dom'
import { actions, router, teamActions, toast } from '@/ee/test/console-mocks'
import { type Console, held, inConsole, LEA, pick, team } from '@/ee/test/console-screens'

import { WriteGuardProvider } from '../frame/WriteGuard'
import type { Team } from './people'
import { TeamScreen } from './TeamScreen'

vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('@/ee/actions/organization-team.actions', async () => (await import('@/ee/test/console-mocks')).teamActions)
vi.mock('@/ee/actions/organization-replays.actions', async () => (await import('@/ee/test/console-mocks')).replayActions)
vi.mock('@/ee/actions/organization-ai-data.actions', async () => (await import('@/ee/test/console-mocks')).aiDataActions)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), BILLING_ENABLED: true }))
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
// The app's logo reads the services catalog, which the console's screens do not need here.
vi.mock('@/components/apps/PaidAppViews', () => ({ AppIcon: () => null }))
vi.mock('@/lib/workspace/workspace-switch', async () => (await import('@/ee/test/console-mocks')).workspaceSwitch)

const DAY_MS = 86_400_000
const inDays = (days: number) => new Date(Date.now() + days * DAY_MS).toISOString()
const invitation = (overrides: Partial<Team['invitations'][number]> = {}): Team['invitations'][number] => ({ id: 'i', email: 'new@nordlys.test', role: 'admin', createdAt: inDays(-1), expiresAt: inDays(6.5), invitedBy: 'Me', ...overrides })

describe('TeamScreen', () => {
    const render = (initial: Team = team(), options?: Console) => {
        actions.listOrganizationTeamAction.mockResolvedValue({ ok: true, ...initial })
        return inConsole(
            <WriteGuardProvider>
                <TeamScreen initial={initial} />
            </WriteGuardProvider>,
            options,
        )
    }

    it('takes someone off at once, and puts them back when refused', async () => {
        const removal = held<unknown>()
        actions.removeOrganizationTeamMemberAction.mockReturnValue(removal.promise)
        await render()
        await pick('Remove from team', 'More for Lea')
        await click(lastButton('Remove'))
        expect(actions.removeOrganizationTeamMemberAction).toHaveBeenCalledWith(LEA)
        await vi.waitFor(() => expect(container.textContent).not.toContain('lea@nordlys.test'))
        await act(async () => removal.answer({ ok: false, error: 'x', code: 'organizationOwnerOnly' }))
        await vi.waitFor(() => expect(container.textContent).toContain('lea@nordlys.test'))
        expect(router.refresh).toHaveBeenCalled()
    })

    it('invites a Member by default, and says the email left', async () => {
        await render()
        await type('#invite-email', '  New@Nordlys.test ')
        await submit()
        expect(actions.inviteOrganizationTeamMemberAction).toHaveBeenCalledExactlyOnceWith('new@nordlys.test', 'admin')
        expect(toast.success).toHaveBeenCalledWith('Invitation sent to new@nordlys.test. They have 7 days to accept.')
    })

    it('hands over the link where no email leaves', async () => {
        actions.inviteOrganizationTeamMemberAction.mockResolvedValue({ ok: true, inviteUrl: 'https://app.test/organization/invite/tok' })
        await render()
        actions.listOrganizationTeamAction.mockResolvedValue({ ok: true, ...team(), invitations: [invitation()] })
        await type('#invite-email', 'new@nordlys.test')
        await submit()
        expect(document.body.textContent).toContain('https://app.test/organization/invite/tok')
        expect(toast.success).not.toHaveBeenCalled()
    })

    it.each([
        ['nobody', 'Enter a valid email address.'],
        ['me@nordlys.test', "That's your email. You're already in."],
        ['LEA@nordlys.test', 'This email is already on the list.'],
        ['new@nordlys.test', 'This email is already on the list.'],
    ])('does not send an invitation to %s', async (email, reason) => {
        await render({ ...team(), invitations: [invitation()] })
        await type('#invite-email', email)
        await submit()
        expect(container.querySelector('[role="alert"]')?.textContent).toBe(reason)
        expect(actions.inviteOrganizationTeamMemberAction).not.toHaveBeenCalled()
    })

    it('sends an expired invitation again', async () => {
        await render({ ...team(), invitations: [invitation({ expiresAt: inDays(-1) })] })
        expect(container.textContent).toContain('Invitation expired')
        await click(button('Resend'))
        expect(teamActions.resendOrganizationTeamInvitationAction).toHaveBeenCalledExactlyOnceWith('i')
        expect(toast.success).toHaveBeenCalledWith('Invitation sent again to new@nordlys.test. The 7 days start over.')
    })

    it('says how long an invitation still works, and cancels it once confirmed', async () => {
        await render({ ...team(), invitations: [invitation()] })
        expect(container.textContent).toContain('expires in 6 days')
        expect(container.textContent).toContain('by Me')
        await pick('Cancel invitation', 'More for new@nordlys.test')
        expect(actions.revokeOrganizationTeamInvitationAction).not.toHaveBeenCalled()
        await click(lastButton('Cancel invitation'))
        expect(actions.revokeOrganizationTeamInvitationAction).toHaveBeenCalledExactlyOnceWith('i')
    })

    it('shows the email it sends to someone who is alone', async () => {
        const [me] = team().members
        await render({ members: [me], invitations: [] })
        expect(container.textContent).toContain('Me invited you to the Nordlys team')
        expect(container.textContent).toContain('No member yet.')
    })

    it('never offers to remove yourself', async () => {
        await render()
        expect(buttons().some(each => each.getAttribute('aria-label') === 'More for Me')).toBe(false)
    })

    it('tells a Member which Admin to ask, every control still live', async () => {
        await render(team(), { role: 'admin' })
        expect(button('Role of Lea').disabled).toBe(false)
        await type('#invite-email', 'new@nordlys.test')
        await submit()
        expect(container.textContent).toContain('Only admins can invite.')
        expect(container.textContent).toContain('Ask Me.')
        await pick('Remove from team', 'More for Lea')
        expect(document.body.textContent).toContain('Only an admin can do this')
        expect(actions.inviteOrganizationTeamMemberAction).not.toHaveBeenCalled()
        expect(actions.removeOrganizationTeamMemberAction).not.toHaveBeenCalled()
    })
})
