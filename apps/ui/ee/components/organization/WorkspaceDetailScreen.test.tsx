// @vitest-environment happy-dom
import { MICROS_PER_CREDIT } from '@rerun/contracts'
import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { button, click, container, lastButton, submit, type } from '@/ee/test/console-dom'
import { actions, enterActiveWorkspace, router, toast } from '@/ee/test/console-mocks'
import { detail, held, LEA, overview, pick, REFUSED, workspace } from '@/ee/test/console-screens'

vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('@/ee/actions/organization-replays.actions', async () => (await import('@/ee/test/console-mocks')).replayActions)
vi.mock('@/ee/actions/organization-ai-data.actions', async () => (await import('@/ee/test/console-mocks')).aiDataActions)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), BILLING_ENABLED: true }))
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
// The app's logo reads the services catalog, which the console's screens do not need here.
vi.mock('@/components/apps/PaidAppViews', () => ({ AppIcon: () => null }))
vi.mock('@/lib/workspace/workspace-switch', async () => (await import('@/ee/test/console-mocks')).workspaceSwitch)

describe('WorkspaceDetailScreen', () => {
    const creditForm = () => document.querySelector('#workspace-credit-amount')!.closest('form')!

    it('leaves the Pro apps accounts as they are for an admin, who is not the one paying for them', async () => {
        await detail({}, { role: 'admin' })
        expect(button('One more account for WhatsApp Pro').disabled).toBe(true)
    })

    it('prices each Pro app on its own row, Slack Pro per coworker, and totals the month as the owner raises them', async () => {
        await detail()
        expect(container.textContent).toContain('$9 per account per month')
        expect(container.textContent).toContain('$3 per coworker per month')
        await click(button('One more coworker for Slack Pro'))
        await click(button('One more account for WhatsApp Pro'))
        expect(container.textContent).toContain('$12 per month')
    })

    it('gives credit once however fast it is clicked, then shows both balances', async () => {
        const allocation = held<{ ok: true }>()
        actions.allocateOrganizationCreditAction.mockReturnValue(allocation.promise)
        await detail()
        await type('#workspace-credit-amount', '20')
        await submit(creditForm())
        await submit(creditForm())
        expect(actions.allocateOrganizationCreditAction).toHaveBeenCalledTimes(1)
        expect(actions.allocateOrganizationCreditAction).toHaveBeenCalledWith({ workspaceId: 7, credits: 20, requestId: expect.any(String) })

        actions.loadOrganizationWorkspaceAction.mockResolvedValue({ ok: true, workspace: workspace({ leftMicros: 70 * MICROS_PER_CREDIT }) })
        actions.loadOrganizationOverviewAction.mockResolvedValue({ ok: true, ...overview([workspace()], 980) })
        await act(async () => allocation.answer({ ok: true }))
        expect(document.querySelector<HTMLInputElement>('#workspace-credit-amount')!.value).toBe('')
        expect(container.textContent).toContain('70')
        expect(container.textContent).toContain('980 in reserve')
    })

    it('sends a refused transfer again under the same request', async () => {
        actions.allocateOrganizationCreditAction.mockResolvedValueOnce(REFUSED)
        await detail()
        await type('#workspace-credit-amount', '20')
        await submit(creditForm())
        expect(container.textContent).toContain('There is not enough credit left in your balance.')
        await submit(creditForm())
        const [first, second] = actions.allocateOrganizationCreditAction.mock.calls
        expect(second[0].requestId).toBe(first[0].requestId)
    })

    it('sends the invitation again, and copies its link', async () => {
        const write = vi.fn<(items: unknown) => Promise<void>>(async () => {})
        vi.stubGlobal('ClipboardItem', class { constructor(readonly parts: Record<string, Promise<Blob>>) {} })
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write } })
        actions.readOrganizationWorkspaceInvitationUrlAction.mockResolvedValue({ ok: true, inviteUrl: 'https://x.test/invite/abc' })
        const waiting = { memberCount: 0, coworkerCount: 0, coworkers: [], machine: 'none' as const, pendingAdmin: { invitationId: LEA, email: 'lea@acme.test', expired: true } }
        actions.loadOrganizationWorkspaceAction.mockResolvedValue({ ok: true, workspace: workspace(waiting) })
        await detail(waiting)
        expect(container.textContent).toContain('The invitation of lea@acme.test expired')
        await click(button('Copy link'))
        const [[copied]] = write.mock.calls as [[[{ parts: Record<string, Promise<Blob>> }]]]
        expect(await (await copied[0].parts['text/plain']).text()).toBe('https://x.test/invite/abc')
        expect(toast.success).toHaveBeenCalledWith('Link copied')
        vi.unstubAllGlobals()
    })

    it.each([
        ['the link is refused', { ok: false, code: 'invitationNotFound' }, 'Invitation not found'],
        ['the browser refuses to copy', { ok: true, inviteUrl: 'https://x.test/invite/abc' }, 'Something went wrong. Please try again.'],
    ])('copies nothing when %s, and says it', async (_, answer, told) => {
        const written: string[] = []
        vi.stubGlobal('ClipboardItem', class { constructor(readonly parts: Record<string, Promise<Blob>>) {} })
        const write = async ([item]: [{ parts: Record<string, Promise<Blob>> }]) => {
            const blob = await item.parts['text/plain']
            if (answer.ok) throw new Error('not allowed')
            written.push(await blob.text())
        }
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write } })
        actions.readOrganizationWorkspaceInvitationUrlAction.mockResolvedValue(answer)
        const waiting = { memberCount: 0, coworkerCount: 0, coworkers: [], machine: 'none' as const, pendingAdmin: { invitationId: LEA, email: 'lea@acme.test', expired: false } }
        actions.loadOrganizationWorkspaceAction.mockResolvedValue({ ok: true, workspace: workspace(waiting) })
        await detail(waiting)
        await click(button('Copy link'))
        expect(written).toEqual([])
        expect(toast.success).not.toHaveBeenCalled()
        expect(toast.error).toHaveBeenCalledExactlyOnceWith(told)
        vi.unstubAllGlobals()
    })

    it('says when less came back than asked', async () => {
        actions.takeBackOrganizationCreditAction.mockResolvedValue({ ok: true, micros: 12 * MICROS_PER_CREDIT })
        await detail()
        await pick('Take back')
        expect(document.querySelectorAll('#credit-amount')).toHaveLength(1)
        await type('[role="dialog"] #credit-amount', '50')
        await submit(document.querySelector('[role="dialog"] form')!)
        expect(toast.info).toHaveBeenCalledWith('Only 12 credits were left to take back')
    })

    it('archives once, and waits for the machine until it is put away', async () => {
        vi.useFakeTimers()
        await detail()
        actions.loadOrganizationWorkspaceAction.mockResolvedValue({ ok: true, workspace: workspace({ status: 'archived', machine: 'archiving' }) })
        await pick('Archive')
        await click(lastButton('Archive'))
        expect(actions.archiveOrganizationWorkspaceAction).toHaveBeenCalledExactlyOnceWith(7)
        expect(container.textContent).toContain('Archiving')

        actions.loadOrganizationWorkspaceAction.mockResolvedValue({ ok: true, workspace: workspace({ status: 'archived', machine: 'archived' }) })
        await act(async () => void (await vi.advanceTimersByTimeAsync(5_000)))
        expect(container.textContent).not.toContain('Archiving')
        expect(button('Restore').disabled).toBe(false)

        const reads = actions.loadOrganizationWorkspaceAction.mock.calls.length
        await act(async () => void (await vi.advanceTimersByTimeAsync(120_000)))
        expect(actions.loadOrganizationWorkspaceAction).toHaveBeenCalledTimes(reads)
    })

    it('stops asking after a while when the job never ends', async () => {
        vi.useFakeTimers()
        actions.loadOrganizationWorkspaceAction.mockResolvedValue({ ok: true, workspace: workspace({ machine: 'restoring' }) })
        await detail({ machine: 'restoring' })
        await act(async () => void (await vi.advanceTimersByTimeAsync(24 * 3_600_000)))
        expect(actions.loadOrganizationWorkspaceAction.mock.calls.length).toBeLessThanOrEqual(61)
        expect(actions.loadOrganizationWorkspaceAction.mock.calls.length).toBeGreaterThan(30)
    })

    it('keeps the page when the server cannot be reached', async () => {
        actions.restartOrganizationWorkspaceAction.mockRejectedValue(new TypeError('fetch failed'))
        actions.loadOrganizationWorkspaceAction.mockRejectedValue(new TypeError('fetch failed'))
        await detail()
        await pick('Restart')
        await click(lastButton('Restart'))
        expect(toast.error).toHaveBeenCalledTimes(1)
        expect(toast.success).not.toHaveBeenCalled()
        expect(container.textContent).toContain('Acme')
    })

    it('restarts, and says so', async () => {
        await detail()
        await pick('Restart')
        await click(lastButton('Restart'))
        expect(toast.success).toHaveBeenCalledWith('The machine is restarting')
    })

    it('opens the workspace once, and stays pending while the app comes', async () => {
        await detail()
        const open = button('Open')
        await click(open)
        await click(open)
        expect(actions.openOrganizationWorkspaceAction).toHaveBeenCalledExactlyOnceWith(7)
        expect(enterActiveWorkspace).toHaveBeenCalledExactlyOnceWith(7)
    })

    it('opens it at the address of its organization when this one does not', async () => {
        const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
        actions.openOrganizationWorkspaceAction.mockResolvedValue({ ok: true, url: 'https://nordlys.rerun.work/?workspace=7' })
        await detail()
        await click(button('Open'))
        expect(assign).toHaveBeenCalledExactlyOnceWith('https://nordlys.rerun.work/?workspace=7')
        expect(enterActiveWorkspace).not.toHaveBeenCalled()
        assign.mockRestore()
    })

    it('stays on a workspace that could not be opened', async () => {
        actions.openOrganizationWorkspaceAction.mockResolvedValue({ ok: false, error: 'x', code: 'organizationSuspended' })
        await detail()
        await click(button('Open'))
        expect(enterActiveWorkspace).not.toHaveBeenCalled()
        expect(toast.error).toHaveBeenCalledTimes(1)
        expect(router.refresh).toHaveBeenCalled()
    })

    it('goes back to the list once deleted', async () => {
        await detail()
        actions.loadOrganizationWorkspaceAction.mockClear()
        await pick('Delete')
        await type('input[aria-label="Acme"]', 'Acme')
        await click(lastButton('Delete'))
        expect(actions.deleteOrganizationWorkspaceAction).toHaveBeenCalledExactlyOnceWith(7)
        expect(router.push).toHaveBeenCalledWith('/organization')
        expect(toast.success).toHaveBeenCalledWith('Acme was deleted')
        expect(actions.loadOrganizationWorkspaceAction).not.toHaveBeenCalled()
    })

    it('loads the console afresh when the tab was on the workspace it deletes', async () => {
        const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
        sessionStorage.setItem('rerun:tab-workspace', '7')
        await detail()
        await pick('Delete')
        await type('input[aria-label="Acme"]', 'Acme')
        await click(lastButton('Delete'))
        expect(assign).toHaveBeenCalledWith('/organization')
        expect(sessionStorage.getItem('rerun:tab-workspace')).toBeNull()
        assign.mockRestore()
    })

    it('stays on a workspace whose machine would not go', async () => {
        actions.deleteOrganizationWorkspaceAction.mockResolvedValue({ ok: false, error: 'x', code: 'workspaceMachineBusy' })
        await detail()
        await pick('Delete')
        await type('input[aria-label="Acme"]', 'Acme')
        await click(lastButton('Delete'))
        expect(router.push).not.toHaveBeenCalled()
        expect(toast.error).toHaveBeenCalledTimes(1)
        expect(actions.loadOrganizationWorkspaceAction).toHaveBeenCalled()
    })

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

    it('asks the server for its page again when the workspace is no longer theirs', async () => {
        actions.loadOrganizationWorkspaceAction.mockResolvedValue({ ok: false, error: 'x', code: 'workspaceNotFound' })
        actions.restoreOrganizationWorkspaceAction.mockResolvedValue({ ok: false, error: 'x', code: 'workspaceNotFound' })
        await detail({ status: 'archived', machine: 'archived' })
        await click(button('Restore'))
        expect(router.refresh).toHaveBeenCalled()
        expect(toast.error).toHaveBeenCalledWith('Workspace not found')
    })

    it('says the usage could not be read', async () => {
        await detail()
        expect(container.textContent).toMatch(/could not|failed/i)
    })
})
