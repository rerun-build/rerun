// @vitest-environment happy-dom
import { MICROS_PER_CREDIT } from '@rerun/contracts'
import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { stubClipboard } from '@/ee/test/clipboard'
import { button, buttons, click, container, isOff, item, lastButton, menu, submit, type } from '@/ee/test/console-dom'
import { actions, billingActions, router, toast } from '@/ee/test/console-mocks'
import { type Console, detail, held, LEA, overview, pick, REFUSED, workspace } from '@/ee/test/console-screens'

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

const MENU = 'More actions for Acme'
const creditForm = () => document.querySelector('#client-credits-amount')!.closest('form')!
const amount = () => document.querySelector<HTMLInputElement>('#client-credits-amount')!
// A page mounted after a change reads its client again: that read answers the same one.
const show = (overrides: Parameters<typeof workspace>[0], options?: Console) => {
    actions.loadOrganizationWorkspaceAction.mockResolvedValue({ ok: true, workspace: workspace(overrides) })
    return detail(overrides, options)
}
const PUT_AWAY = { status: 'archived', machine: 'archived' } as const
const SUSPENDED = 'You can’t change this while Nordlys is suspended'

describe('the credits of a client', () => {
    it('gives them once however fast it is clicked, then shows both balances', async () => {
        const allocation = held<{ ok: true }>()
        actions.allocateOrganizationCreditAction.mockReturnValue(allocation.promise)
        await detail()
        await type('#client-credits-amount', '20')
        await submit(creditForm())
        await submit(creditForm())
        expect(actions.allocateOrganizationCreditAction).toHaveBeenCalledExactlyOnceWith({ workspaceId: 7, credits: 20, requestId: expect.any(String) })

        actions.loadOrganizationWorkspaceAction.mockResolvedValue({ ok: true, workspace: workspace({ leftMicros: 70 * MICROS_PER_CREDIT }) })
        actions.loadOrganizationOverviewAction.mockResolvedValue({ ok: true, ...overview([workspace()], 980) })
        await act(async () => allocation.answer({ ok: true }))
        expect(amount().value).toBe('')
        expect(container.textContent).toContain('70')
        expect(container.textContent).toContain('980 in reserve')
        expect(toast.success).toHaveBeenCalledWith('20 credits added to Acme.')
    })

    it('sends a refused transfer again under the same request', async () => {
        actions.allocateOrganizationCreditAction.mockResolvedValueOnce(REFUSED)
        await detail()
        await type('#client-credits-amount', '20')
        await submit(creditForm())
        expect(container.textContent).toContain('There is not enough credit left in your balance.')
        await submit(creditForm())
        const [first, second] = actions.allocateOrganizationCreditAction.mock.calls
        expect(second[0].requestId).toBe(first[0].requestId)
    })

    it('says when less came back than asked', async () => {
        actions.takeBackOrganizationCreditAction.mockResolvedValue({ ok: true, micros: 12 * MICROS_PER_CREDIT })
        await detail()
        await pick('Take back credits', MENU)
        await type('[role="dialog"] #credit-amount', '50')
        await submit(document.querySelector('[role="dialog"] form')!)
        expect(toast.info).toHaveBeenCalledWith('Only 12 credits were left to take back')
    })

    it('says the usage could not be read', async () => {
        await detail()
        expect(container.textContent).toContain('Failed to load your credit usage')
    })
})

describe('the invitation of its admin', () => {
    const waiting = { memberCount: 0, coworkerCount: 0, coworkers: [], machine: 'none' as const, pendingAdmin: { invitationId: LEA, email: 'lea@acme.test', expired: true } }

    it('goes out again, and its link is copied', async () => {
        const copied = stubClipboard()
        actions.readOrganizationWorkspaceInvitationUrlAction.mockResolvedValue({ ok: true, inviteUrl: 'https://x.test/invite/abc' })
        await show(waiting)
        expect(container.textContent).toContain('The invite of lea@acme.test expired')
        await click(button('Copy invite link'))
        expect(copied).toEqual(['https://x.test/invite/abc'])
        expect(toast.success).toHaveBeenCalledWith('Invite link copied.')
        await click(button('Resend invite'))
        expect(actions.resendOrganizationWorkspaceInvitationAction).toHaveBeenCalledExactlyOnceWith(7, LEA)
    })

    it('copies nothing when the link is refused, and says it', async () => {
        const copied = stubClipboard()
        actions.readOrganizationWorkspaceInvitationUrlAction.mockResolvedValue({ ok: false, code: 'invitationNotFound' })
        await show(waiting)
        await click(button('Copy invite link'))
        expect(copied).toEqual([])
        expect(toast.success).not.toHaveBeenCalled()
        expect(toast.error).toHaveBeenCalledExactlyOnceWith('Invitation not found')
    })

    it('says it when the browser refuses to copy', async () => {
        stubClipboard()
        vi.spyOn(navigator.clipboard, 'write').mockRejectedValue(new Error('not allowed'))
        actions.readOrganizationWorkspaceInvitationUrlAction.mockResolvedValue({ ok: true, inviteUrl: 'https://x.test/invite/abc' })
        await show(waiting)
        await click(button('Copy invite link'))
        expect(toast.success).not.toHaveBeenCalled()
        expect(toast.error).toHaveBeenCalledExactlyOnceWith('Something went wrong. Please try again.')
    })
})

describe('its machine', () => {
    it('archives once, and waits for the machine until it is put away', async () => {
        vi.useFakeTimers()
        await detail()
        actions.loadOrganizationWorkspaceAction.mockResolvedValue({ ok: true, workspace: workspace({ status: 'archived', machine: 'archiving' }) })
        await pick('Archive', MENU)
        await click(lastButton('Archive'))
        expect(actions.archiveOrganizationWorkspaceAction).toHaveBeenCalledExactlyOnceWith(7)
        expect(toast.success).toHaveBeenCalledWith('Acme is archived. You have a free workspace.')
        expect(container.textContent).toContain('Archiving Acme')

        actions.loadOrganizationWorkspaceAction.mockResolvedValue({ ok: true, workspace: workspace({ status: 'archived', machine: 'archived' }) })
        await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)))
        expect(container.textContent).not.toContain('Archiving')
        expect(button('Restore').disabled).toBe(false)

        const reads = actions.loadOrganizationWorkspaceAction.mock.calls.length
        await act(async () => void (await vi.advanceTimersByTimeAsync(120_000)))
        expect(actions.loadOrganizationWorkspaceAction).toHaveBeenCalledTimes(reads)
    })

    it('stops asking after a while when the job never ends', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
        await show({ machine: 'restoring' })
        await act(async () => void (await vi.advanceTimersByTimeAsync(2 * 3_600_000)))
        expect(actions.loadOrganizationWorkspaceAction.mock.calls.length).toBeLessThanOrEqual(61)
        expect(actions.loadOrganizationWorkspaceAction.mock.calls.length).toBeGreaterThan(30)
    })

    it('restarts, and says so', async () => {
        await detail()
        await pick('Restart machine', MENU)
        await click(lastButton('Restart'))
        expect(actions.restartOrganizationWorkspaceAction).toHaveBeenCalledExactlyOnceWith(7)
        expect(toast.success).toHaveBeenCalledWith('The machine is restarting')
    })

    it('keeps the page when the server cannot be reached', async () => {
        actions.restartOrganizationWorkspaceAction.mockRejectedValue(new TypeError('fetch failed'))
        actions.loadOrganizationWorkspaceAction.mockRejectedValue(new TypeError('fetch failed'))
        await detail()
        await pick('Restart machine', MENU)
        await click(lastButton('Restart'))
        expect(toast.error).toHaveBeenCalledTimes(1)
        expect(toast.success).not.toHaveBeenCalled()
        expect(container.textContent).toContain('Acme')
    })

    it('moves to another size, billed to the organization', async () => {
        await detail()
        await click(button('Change size'))
        await click(buttons().find(candidate => candidate.hasAttribute('aria-pressed') && candidate.textContent?.startsWith('Large'))!)
        await click(lastButton('Move to Large'))
        expect(billingActions.resizeOrganizationWorkspaceAction).toHaveBeenCalledExactlyOnceWith(7, 'large', expect.any(String), false)
    })

    it('asks the server for its page again when the workspace is no longer theirs', async () => {
        actions.loadOrganizationWorkspaceAction.mockResolvedValue({ ok: false, error: 'x', code: 'workspaceNotFound' })
        actions.restoreOrganizationWorkspaceAction.mockResolvedValue({ ok: false, error: 'x', code: 'workspaceNotFound' })
        await detail(PUT_AWAY)
        await click(button('Restore'))
        expect(router.refresh).toHaveBeenCalled()
        expect(toast.error).toHaveBeenCalledWith('Workspace not found')
    })

    it('says what to do once the server finds every workspace of the plan in use', async () => {
        actions.restoreOrganizationWorkspaceAction.mockResolvedValue({ ok: false, error: 'x', code: 'organizationWorkspaceLimit' })
        const others = [8, 9, 10].map(id => workspace({ id, name: `Client ${id}` }))
        await show(PUT_AWAY, { shown: overview([workspace(PUT_AWAY), ...others]) })
        await click(button('Restore Acme'))
        expect(actions.restoreOrganizationWorkspaceAction).toHaveBeenCalledOnce()
        expect(container.textContent).toContain('Archive a client to free its workspace.')
    })
})

describe('its people', () => {
    it('takes a removed person off at once, and puts them back when refused', async () => {
        const removal = held<unknown>()
        actions.removeOrganizationWorkspaceMemberAction.mockReturnValue(removal.promise)
        await detail()
        await click(button('Remove jo@acme.test'))
        await click(lastButton('Remove'))
        expect(container.textContent).not.toContain('jo@acme.test')
        await act(async () => removal.answer({ ok: false, error: 'x', code: 'generic' }))
        expect(container.textContent).toContain('jo@acme.test')
        expect(toast.error).toHaveBeenCalledTimes(1)
    })

    it('changes the role of one', async () => {
        await detail()
        await menu('Role of jo@acme.test')
        await click([...document.querySelectorAll<HTMLElement>('[role="option"]')].find(option => option.textContent?.startsWith('Admin'))!)
        expect(actions.setOrganizationWorkspaceMemberRoleAction).toHaveBeenCalledExactlyOnceWith(7, 'jo', 'admin')
    })
})

describe('who may change what', () => {
    it('changes nothing under a suspended organization, and says it', async () => {
        await detail({}, { suspended: true })
        for (const name of ['Open workspace', 'Add credits', 'Invite', 'Remove jo@acme.test', 'Change size']) {
            await click(button(name))
            expect(document.body.textContent, name).toContain(SUSPENDED)
            await click(button('Got it'))
        }
        await pick('Delete workspace', MENU)
        await vi.waitFor(() => expect(document.body.textContent).toContain(SUSPENDED))
        expect(document.querySelector('[role="alertdialog"]')).toBeNull()
        expect(actions.openOrganizationWorkspaceAction).not.toHaveBeenCalled()
        expect(document.querySelector('#invite-email')).toBeNull()
    })

    it('lets a member give credits, and keeps what is paid each month to an admin', async () => {
        await detail({}, { role: 'admin' })
        await type('#client-credits-amount', '20')
        await submit(creditForm())
        expect(actions.allocateOrganizationCreditAction).toHaveBeenCalledTimes(1)

        await click(button('Change size'))
        expect(document.body.textContent).toContain('Only an admin can do this')
        expect(document.querySelector('[role="dialog"] [aria-pressed]')).toBeNull()
        await click(button('Got it'))
        await click(button('One more account for WhatsApp Pro'))
        expect(document.body.textContent).toContain('Only an admin can do this')
        expect(container.textContent).not.toContain('$9 per month')
    })

    it('leaves only what an archived client still allows', async () => {
        await show(PUT_AWAY)
        await menu(MENU)
        expect([...document.querySelectorAll('[role="menuitem"]')].map(entry => entry.textContent)).toEqual(['Take back credits', 'Delete workspace'])
        expect(isOff(item('Take back credits'))).toBe(false)
    })
})
