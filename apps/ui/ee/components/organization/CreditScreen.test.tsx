// @vitest-environment happy-dom
import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { button, buttons, clear, click, container, lastButton, submit, type } from '@/ee/test/console-dom'
import { actions, place, router, toast } from '@/ee/test/console-mocks'
import { credit, detail, inConsole, movement, overview, pick, REFUSED, workspace } from '@/ee/test/console-screens'

import { CreditCheckoutReturn } from './CreditCheckoutReturn'
import { CreditScreen } from './CreditScreen'
import { WriteGuardProvider } from './frame/WriteGuard'

vi.mock('@/ee/actions/organization.actions', async () => (await import('@/ee/test/console-mocks')).actions)
vi.mock('@/ee/actions/organization-replays.actions', async () => (await import('@/ee/test/console-mocks')).replayActions)
vi.mock('@/ee/actions/organization-ai-data.actions', async () => (await import('@/ee/test/console-mocks')).aiDataActions)
vi.mock('@/lib/reads/read-from-hub', async () => (await import('@/ee/test/console-mocks')).hubReads)
vi.mock('next/navigation', async () => (await import('@/ee/test/console-mocks')).navigation)
vi.mock('@rerun/cloud/billing', async importOriginal => ({ ...(await importOriginal<object>()), BILLING_ENABLED: true }))
// NumberFlow draws through a custom element happy-dom cannot run.
vi.mock('@number-flow/react', () => ({ default: ({ value }: { value: number }) => String(value) }))
vi.mock('sonner', async () => ({ toast: (await import('@/ee/test/console-mocks')).toast }))
// The app's logo reads the services catalog, which the console's screens do not need here.
vi.mock('@/components/apps/PaidAppViews', () => ({ AppIcon: () => null }))
vi.mock('@/lib/workspace/workspace-switch', async () => (await import('@/ee/test/console-mocks')).workspaceSwitch)

describe('CreditScreen', () => {
    const showMore = () => buttons().find(candidate => candidate.textContent?.trim() === 'Show more')

    it('shows older movements under the ones it has, and keeps them after a transfer', async () => {
        let latest = [movement(60), movement(59)]
        actions.loadOrganizationCreditAction.mockImplementation(async (before?: number) => ({ ok: true, ...credit(before ? { movements: [movement(58)], nextBeforeSeq: null } : { movements: latest, nextBeforeSeq: 59 }) }))
        await inConsole(<CreditScreen initial={credit({ movements: latest, nextBeforeSeq: 59 })} />)
        await click(showMore()!)
        expect(actions.loadOrganizationCreditAction).toHaveBeenLastCalledWith(59)
        expect(container.querySelectorAll('time')).toHaveLength(3)
        expect(showMore()).toBeUndefined()

        latest = [movement(61), movement(60)]
        await act(async () => {
            vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60_000)
            document.dispatchEvent(new Event('visibilitychange'))
        })
        vi.restoreAllMocks()
        expect(container.querySelectorAll('time')).toHaveLength(4)
        expect(showMore()).toBeUndefined()
    })
})

describe('CreditScreen, several at once', () => {
    it('gives one after the other, reads the page once, and says which did not go through', async () => {
        const clients = [workspace(), workspace({ id: 8, name: 'Globex' })]
        actions.allocateOrganizationCreditAction.mockImplementation(async ({ workspaceId }: { workspaceId: number }) => (workspaceId === 8 ? REFUSED : { ok: true }))
        actions.loadOrganizationOverviewAction.mockResolvedValue({ ok: true, ...overview(clients) })
        await inConsole(<CreditScreen initial={credit()} />, { shown: overview(clients) })
        await pick('Give to several clients')
        await type('input[aria-label="Credits for Acme"]', '10')
        await type('input[aria-label="Credits for Globex"]', '20')
        actions.loadOrganizationCreditAction.mockClear()
        await submit()
        expect(actions.allocateOrganizationCreditAction.mock.calls.map(([{ workspaceId, credits }]) => [workspaceId, credits])).toEqual([[7, 10], [8, 20]])
        expect(actions.loadOrganizationCreditAction).toHaveBeenCalledTimes(1)
        expect(document.querySelector('[role="dialog"]')!.textContent).toContain('There is not enough credit left in your balance.')
        expect(document.querySelector<HTMLInputElement>('input[aria-label="Credits for Acme"]')!.value).toBe('')
        expect(document.querySelector<HTMLInputElement>('input[aria-label="Credits for Globex"]')!.value).toBe('20')
    })
})

describe('a suspended organization', () => {
    it('says why instead of buying, giving or taking back', async () => {
        const guarded = (
            <WriteGuardProvider>
                <CreditScreen initial={credit()} />
            </WriteGuardProvider>
        )
        await inConsole(guarded, { suspended: true })
        for (const name of ['Buy credits', 'Add credits']) {
            expect(button(name).disabled, name).toBe(false)
            await click(button(name))
            expect(document.body.textContent, name).toContain('while Nordlys is suspended')
            await click(button('Got it'))
        }
        await pick('Take back credits')
        await vi.waitFor(() => expect(document.body.textContent).toContain('while Nordlys is suspended'))
        expect(document.querySelector('#credit-amount')).toBeNull()
    })
})

describe('buying credits', () => {
    it('sends the amount picked to Stripe from the Credit page, and from a workspace with its id', async () => {
        actions.buyOrganizationCreditAction.mockResolvedValue(REFUSED)
        await inConsole(<CreditScreen initial={credit({ balanceMicros: 0, movements: [] })} />, { shown: overview([workspace()], 0) })
        await click(button('Buy credits'))
        await click(lastButton('Pay $100 on Stripe'))
        expect(actions.buyOrganizationCreditAction).toHaveBeenCalledWith({ dollars: 100, workspaceId: undefined, currency: 'usd' })
        expect(toast.error).toHaveBeenCalled()

        await clear()
        await detail({ coworkerCount: 0, leftMicros: 0 }, { shown: overview([workspace({ coworkerCount: 0, leftMicros: 0 })], 0) })
        await click(button('Buy credits'))
        await click(lastButton('Pay $100 on Stripe'))
        expect(actions.buyOrganizationCreditAction).toHaveBeenLastCalledWith({ dollars: 100, workspaceId: 7, currency: 'usd' })
    })

    it('confirms the purchase back from Stripe, once, then reads the reserve again', async () => {
        window.history.replaceState(null, '', '/organization/credit?credit=success&session_id=cs_1')
        place.search = new URLSearchParams('credit=success&session_id=cs_1')
        actions.confirmOrganizationCreditCheckoutAction.mockResolvedValue({ ok: true, credits: 10_000 })
        await inConsole(<CreditCheckoutReturn />)
        expect(actions.confirmOrganizationCreditCheckoutAction).toHaveBeenCalledTimes(1)
        expect(actions.confirmOrganizationCreditCheckoutAction).toHaveBeenCalledWith('cs_1')
        expect(window.location.search).toBe('')
        expect(router.refresh).toHaveBeenCalled()
        expect(toast.success).toHaveBeenCalledWith('Credits added to your reserve', { description: '10,000 credits are ready to give.' })
    })

    it('says why a purchase could not be confirmed', async () => {
        place.search = new URLSearchParams('credit=success&session_id=cs_1')
        actions.confirmOrganizationCreditCheckoutAction.mockResolvedValue(REFUSED)
        await inConsole(<CreditCheckoutReturn />)
        expect(toast.error).toHaveBeenCalled()
        expect(toast.success).not.toHaveBeenCalled()
    })
})
