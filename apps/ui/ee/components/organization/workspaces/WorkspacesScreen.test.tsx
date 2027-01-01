// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest'

import { button, click, container, item, menu, submit, type } from '@/ee/test/console-dom'
import { actions, billingActions, hubReads, router, startActions, toast } from '@/ee/test/console-mocks'
import { type Console, inConsole, LEA, overview, REFUSED, workspace } from '@/ee/test/console-screens'

import { WriteGuardProvider } from '../frame/WriteGuard'
import type { FirstClientState } from './FirstClient'
import { WorkspacesScreen } from './WorkspacesScreen'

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

const NO_FIRST: FirstClientState = { planNotStarted: false, waiting: null }
const show = (options: Console = {}, first = NO_FIRST) =>
    inConsole(
        <WriteGuardProvider>
            <WorkspacesScreen first={first} />
        </WriteGuardProvider>,
        options,
    )
const newWorkspace = () => container.querySelector<HTMLAnchorElement>('a[href="/organization/workspaces/new"]')!
const full = () => overview([workspace(), workspace({ id: 8, name: 'Globex' }), workspace({ id: 9, name: 'Initech' })])

describe('WorkspacesScreen', () => {
    it('sends an invitation again, and says to whom', async () => {
        const invited = workspace({ memberCount: 0, machine: 'none', pendingAdmin: { invitationId: LEA, email: 'lea@acme.test', expired: false } })
        await show({ shown: overview([invited]) })
        await click(button('Resend invite'))
        expect(actions.resendOrganizationWorkspaceInvitationAction).toHaveBeenCalledExactlyOnceWith(7, LEA)
        expect(toast.success).toHaveBeenCalledWith('Invite sent again to lea@acme.test. It works for 7 days.')
        expect(actions.loadOrganizationOverviewAction).toHaveBeenCalled()
    })

    it('gives credits to one that is out of them, then reads the console again', async () => {
        await show({ shown: overview([workspace({ leftMicros: 0 })]) })
        await click(button('Add credits'))
        await type('#credit-amount', '20')
        actions.loadOrganizationOverviewAction.mockResolvedValue({ ok: true, ...overview() })
        await submit()
        expect(actions.allocateOrganizationCreditAction).toHaveBeenCalledExactlyOnceWith({ workspaceId: 7, credits: 20, requestId: expect.any(String) })
        expect(container.textContent).toContain('50 credits, nothing spent this month')
        expect(document.querySelector('form')).toBeNull()
    })

    it('leads to its page, which sells credits, when the reserve is empty', async () => {
        await show({ shown: overview([workspace({ leftMicros: 0 })], 0) })
        await click(button('Add credits'))
        expect(router.push).toHaveBeenCalledExactlyOnceWith('/organization/workspaces/7#credits')
        expect(document.querySelector('#credit-amount')).toBeNull()
    })

    it('says the organization is suspended instead of changing anything', async () => {
        await show({ suspended: true, shown: overview([workspace({ leftMicros: 0 })]) })
        await click(button('Add credits'))
        expect(document.querySelector('#credit-amount')).toBeNull()
        expect(document.body.textContent).toContain('You can’t change this while Nordlys is suspended')
        await click(button('Got it'))
        await menu('More for Acme')
        await click(item('Open workspace'))
        await vi.waitFor(() => expect(document.body.textContent).toContain('You can’t change this while Nordlys is suspended'))
        expect(actions.openOrganizationWorkspaceAction).not.toHaveBeenCalled()
    })
})

describe('every workspace in use', () => {
    it('offers an admin one more, at the price of its own grid', async () => {
        hubReads.readFromHub.mockResolvedValue({ seats: 5, tiers: [{ up_to: 'inf', unit_amount: 1500 }] })
        const clients = [7, 8, 9, 10, 11].map(id => workspace({ id, name: `Client ${id}` }))
        await show({ selfBilled: true, shown: { ...overview(clients), maxWorkspaces: 5 } })
        await click(newWorkspace())
        expect(container.textContent).toContain('You use your 5 workspaces')
        await vi.waitFor(() => expect(button('Add a workspace for $15 more per month').disabled).toBe(false))
    })

    it('still offers it when the price could not be read', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
        hubReads.readFromHub.mockRejectedValue(new Error('Stripe is down'))
        billingActions.quoteOrganizationSeatsAction.mockReturnValue(new Promise(() => {}))
        await show({ selfBilled: true, shown: full() })
        await click(newWorkspace())
        await click(button('Client workspaces'))
        expect(document.body.textContent).toContain('Workspaces you pay for')
        logged.mockRestore()
    })

    it('tells a member who to ask', async () => {
        await show({ role: 'admin', selfBilled: true, shown: full() })
        await click(newWorkspace())
        expect(container.textContent).toContain('All your workspaces are in use. Ask an admin to add one.')
        expect(hubReads.readFromHub).not.toHaveBeenCalledWith('organizationSeatPrice')
    })

    it('says when the trial opens the others', async () => {
        hubReads.readFromHub.mockResolvedValue({ seats: 10, tiers: null })
        await show({ billingNotice: { status: 'trialing', date: '2026-12-20T12:00:00Z' }, shown: { ...overview(), maxWorkspaces: 1 } })
        await click(newWorkspace())
        expect(container.textContent).toContain('Your trial holds 1 client workspace.')
        await vi.waitFor(() => expect(container.querySelector('a[href="/organization/billing"]')?.textContent).toBe('Pay now to open all 10'))
    })
})

describe('a client the plan could not create', () => {
    const first: FirstClientState = { planNotStarted: false, waiting: { name: 'Delta', iconUrl: null, trialRefused: false } }

    it('creates it once asked again, then opens its page', async () => {
        startActions.createWaitingClientAction.mockResolvedValue({ ok: true, client: { workspaceId: 12 } })
        await show({ shown: overview([]) }, first)
        await click(button('Create Delta'))
        expect(toast.success).toHaveBeenCalledWith('Delta is ready.')
        expect(router.push).toHaveBeenCalledExactlyOnceWith('/organization/workspaces/12')
    })

    it('stays on the page with the reason of a refusal', async () => {
        startActions.createWaitingClientAction.mockResolvedValue(REFUSED)
        await show({ shown: overview([]) }, first)
        await click(button('Create Delta'))
        expect(toast.error).toHaveBeenCalledTimes(1)
        expect(router.push).not.toHaveBeenCalled()
        expect(button('Create Delta').disabled).toBe(false)
    })
})
