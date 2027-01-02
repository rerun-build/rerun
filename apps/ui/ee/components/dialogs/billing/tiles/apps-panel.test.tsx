// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { addAppSlotAction, removeAppSlotAction } from '@/app/api/_actions/apps.actions'
import { runPlanChange } from '@/ee/lib/billing/plan-payment'
import type { SubscriptionState } from '@/ee/services/billing'
import type { PanelProps, TilesData } from './views'

vi.mock('@number-flow/react', () => ({ default: ({ value }: { value: number }) => String(value) }))
vi.mock('@/app/api/_actions/apps.actions', () => ({ addAppSlotAction: vi.fn(), removeAppSlotAction: vi.fn(), getAppsOverviewAction: vi.fn() }))
vi.mock('@/ee/lib/billing/plan-payment', () => ({ runPlanChange: vi.fn() }))
vi.mock('@/components/vault/useCreditSoldApps', () => ({ useCreditSoldApps: () => [], openCreditSoldApp: vi.fn() }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: {} }) }))
vi.mock('@/hooks/useCan', () => ({ useCan: () => true }))
vi.mock('../usePlanQuote', () => ({ usePlanQuote: () => null }))

const { AppsPanel } = await import('./AppsPanel')

const state = (status: string, whatsapp = 1) =>
    ({
        status,
        quantities: { linkedin_slot: 0, whatsapp_slot: whatsapp, storage_pack: 0 },
        interval: 'monthly',
        currency: 'usd',
        machineSize: 'small',
        monthlyDiscountCents: 0,
        addonDiscountCents: { linkedin_slot: 0, whatsapp_slot: 0, storage_pack: 0 },
        periodEnd: '2027-01-07T12:00:00Z',
        paused: false,
        cancelAtPeriodEnd: false,
    }) as unknown as SubscriptionState

const onDone = vi.fn()
let container: HTMLDivElement
let root: Root

// `inUse` is null while the accounts are read.
function show(shown: SubscriptionState, inUse: number | null) {
    const appSlots = inUse === null ? {} : { whatsapp: { loaded: true, overview: { slotsInUse: inUse, subscriberTrialEndsAt: null } } }
    const props = { state: shown, data: { apps: ['whatsapp'], appSlots } as unknown as TilesData, go: vi.fn(), onBack: vi.fn(), onDone } satisfies PanelProps
    return act(async () => root.render(createElement(AppsPanel, props)))
}

const button = (label: string) => [...document.querySelectorAll('button')].find(each => each.getAttribute('aria-label') === label || each.textContent === label)!
const click = (label: string) => act(async () => button(label).click())
const LESS = 'One WhatsApp Pro slot less'

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.clearAllMocks()
    container = document.body.appendChild(document.createElement('div'))
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

describe('the slot of a paid app during the trial', () => {
    it('is given back at once when no account fills it, without touching the plan', async () => {
        vi.mocked(removeAppSlotAction).mockResolvedValue({ ok: true, value: undefined } as never)
        await show(state('trialing'), 0)
        expect(button(LESS).disabled).toBe(false)

        await click(LESS)
        expect(document.body.textContent).not.toContain('stays on your plan until')
        await click('Save')

        expect(removeAppSlotAction).toHaveBeenCalledExactlyOnceWith('whatsapp')
        expect(addAppSlotAction).not.toHaveBeenCalled()
        expect(runPlanChange).not.toHaveBeenCalled()
        expect(onDone).toHaveBeenCalledWith({ title: 'Slots updated', body: 'Pro starts without it.' })
    })

    it.each([
        ['an account fills it', 1],
        ['its accounts are still read', null],
    ])('stays while %s', async (_label, inUse) => {
        await show(state('trialing'), inUse)
        expect(button(LESS).disabled).toBe(true)
    })

    it('leaves at the renewal once the plan is paid', async () => {
        vi.mocked(runPlanChange).mockResolvedValue({ ok: true } as never)
        await show(state('active'), 0)
        await click(LESS)
        expect(document.body.textContent).toContain('stays on your plan until')
        await click('Save')
        expect(runPlanChange).toHaveBeenCalled()
        expect(removeAppSlotAction).not.toHaveBeenCalled()
    })
})
