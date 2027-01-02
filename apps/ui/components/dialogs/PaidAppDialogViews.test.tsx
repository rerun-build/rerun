// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AppsOverview } from '@/lib/apps/types'

vi.mock('@/hooks/useCatalogServices', () => ({ useCatalogServices: () => ({ resolved: new Map() }) }))
vi.mock('@/supabase/session/SessionProvider', () => ({}))
vi.mock('@/hooks/useCan', () => ({ useCan: () => true }))
vi.mock('@/components/brand/useWorkspaceManager', () => ({ useWorkspaceManager: () => ({ name: 'Nordlys', supportEmail: null, billingUrl: null }) }))

const { WhatsappProDialogView } = await import('./WhatsappProDialogView')
type SenderRoutingProps = NonNullable<Parameters<typeof WhatsappProDialogView>[0]['senderRouting']>
const { LinkedinProDialogView } = await import('./LinkedinProDialogView')

const overview = (slug: AppsOverview['slug']): AppsOverview => ({
    slug,
    name: slug,
    stripeSlots: 1,
    heldSlots: 0,
    slotPriceCents: 1900,
    planPriceCents: 2900,
    interval: 'monthly',
    currency: 'usd',
    workspaceTrialing: false,
    subscribed: true,
    slotsCheckout: false,
    slotsCheckoutTrialDays: 0,
    lifetime: false,
    slotsEndAt: null,
    resumes: null,
    paused: false,
    subscriberTrialEndsAt: null,
    managed: false,
    allowance: 'free_slot',
    slotsInUse: 0,
    canRemoveSlot: false,
    accountCount: 0,
    connections: [],
})

const noop = () => {}
const handlers = { onOpenChange: noop, onConnectStart: noop, onReconnect: noop, onDisconnect: noop, onAddSlot: noop, onRemoveSlot: noop, onBack: noop, onDone: noop }

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

const header = () => document.querySelector('[data-slot=dialog-header]:not(.sr-only)')
const title = () => header()?.querySelector('[data-slot=dialog-title]')?.textContent ?? null
const backButtons = () => [...document.querySelectorAll<HTMLButtonElement>('[data-slot=dialog-content] button')].filter(button => button.getAttribute('aria-label')?.startsWith('Back') || button.getAttribute('aria-label')?.startsWith('Cancel the'))

describe('WhatsApp Pro dialog', () => {
    const show = (screen: Parameters<typeof WhatsappProDialogView>[0]['screen'], onBack = noop, senderRouting?: SenderRoutingProps, shown = overview('whatsapp'), error: string | null = null) =>
        act(() =>
            root.render(
                <WhatsappProDialogView
                    open
                    {...handlers}
                    onBack={onBack}
                    overview={shown}
                    screen={screen}
                    pending={null}
                    error={error}
                    defaultCountry="FR"
                    defaultMethod="qr"
                    onSubmitNumber={noop}
                    onNewCode={noop}
                    onSwitchMethod={noop}
                    senderRouting={senderRouting}
                />
            )
        )

    it('goes back from the header on the number step, with no header in the body', async () => {
        const onBack = vi.fn()
        show({ kind: 'connect', reconnect: null }, onBack)
        expect(title()).toContain('Link WhatsApp')
        expect(backButtons().map(button => button.getAttribute('aria-label'))).toEqual(['Back to WhatsApp Pro'])
        await act(async () => backButtons()[0].click())
        expect(onBack).toHaveBeenCalledTimes(1)
    })

    it('goes back to the number from the link step', () => {
        show({ kind: 'link', connectionId: 'c1', method: 'qr', phoneNumber: '+33612345678', link: null, expired: false })
        expect(title()).toContain('Link the phone')
        expect(backButtons().map(button => button.getAttribute('aria-label'))).toEqual(['Back to Link WhatsApp'])
    })

    it('keeps the success screen whole, without a visible header', () => {
        show({ kind: 'success', label: 'Shop' })
        expect(header()).toBeNull()
    })

    const routing = (view: SenderRoutingProps['view']): SenderRoutingProps => ({ view, onOpen: vi.fn(), onAdd: vi.fn(async () => true), onRouteAgent: vi.fn(), onRemove: vi.fn(), onUnlisted: vi.fn() })
    const TEAM: SenderRoutingProps['view'] = {
        connectionId: 'c1',
        label: 'Le Comptoir',
        senders: [{ id: 'r1', name: 'Deniz', number: '+905330002207', agentId: 'a-sales' }],
        unlisted: { kind: 'everyone' },
        access: {},
        coworkers: [
            { id: 'a-chief', address: 'foreman', name: 'Chief of Staff' },
            { id: 'a-sales', address: 'a-sales', name: 'Sales' },
        ],
    }

    // A client workspace of an agency: the agency gives its accounts, it never sees a price nor buys one.
    it('asks the agency for another account once every one it gave is taken, with no price', () => {
        const connection = { id: 'c1', label: 'Le Comptoir', status: 'connected' as const, pauseReason: null, pausedUntil: null, createdAt: '2026-12-01T00:00:00Z', agents: [] }
        show({ kind: 'accounts' }, noop, undefined, { ...overview('whatsapp'), managed: true, allowance: 'buy_slot', connections: [connection], accountCount: 1 })
        const text = document.body.textContent ?? ''
        expect(text).toContain('Ask Nordlys to add an account')
        expect(text).toContain('given by Nordlys')
        expect(text).not.toMatch(/\$|\/mo/)
    })

    it('opens who answers from a connected number', async () => {
        const senderRouting = routing(null)
        const connection = { id: 'c1', label: 'Le Comptoir', status: 'connected' as const, pauseReason: null, pausedUntil: null, createdAt: '2026-12-01T00:00:00Z', agents: [] }
        show({ kind: 'accounts' }, noop, senderRouting, { ...overview('whatsapp'), connections: [connection], accountCount: 1 })
        const open = document.querySelector<HTMLButtonElement>('button[aria-label="Who answers on Le Comptoir"]')
        expect(open).not.toBeNull()
        await act(async () => open?.click())
        expect(senderRouting.onOpen).toHaveBeenCalledWith(connection)
    })

    it('lists each sender with their coworker, under a header that goes back to the numbers', async () => {
        const senderRouting = routing(TEAM)
        show({ kind: 'routing', connectionId: 'c1', label: 'Le Comptoir' }, noop, senderRouting)
        expect(title()).toContain('Who answers')
        expect(backButtons().map(button => button.getAttribute('aria-label'))).toEqual(['Back to WhatsApp Pro'])
        const body = document.querySelector('[data-slot=dialog-content]')?.textContent ?? ''
        expect(body).toContain('Deniz')
        expect(body).toContain('Sales')
        expect(body).toContain('Every coworker on it')
        await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Remove Deniz"]')?.click())
        expect(senderRouting.onRemove).toHaveBeenCalledWith(TEAM?.senders[0])
    })

    it('shows the skeleton while the routes of another number are still loading', () => {
        show({ kind: 'routing', connectionId: 'c2', label: 'Support' }, noop, routing(TEAM))
        expect(document.querySelector('[data-slot=dialog-content]')?.textContent).not.toContain('Deniz')
    })

    it('says why when the routes could not be loaded, instead of loading forever', () => {
        show({ kind: 'routing', connectionId: 'c1', label: 'Le Comptoir' }, noop, routing(null), overview('whatsapp'), 'Could not load who answers on this number')
        expect(document.querySelector('[data-slot=dialog-content] [role=alert]')?.textContent).toContain('Could not load who answers on this number')
    })

    it('adds no sender until a coworker is picked for them', async () => {
        const senderRouting = routing(TEAM)
        show({ kind: 'routing', connectionId: 'c1', label: 'Le Comptoir' }, noop, senderRouting)
        await act(async () => [...document.querySelectorAll<HTMLButtonElement>('button')].find(button => button.textContent === 'Add a sender')?.click())
        const number = document.querySelector<HTMLInputElement>('input[type=tel]')
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
        await act(async () => {
            setValue?.call(number, '+33 6 12 34 56 78')
            number?.dispatchEvent(new Event('input', { bubbles: true }))
        })
        expect(document.querySelector('[aria-label="Answered by"]')?.textContent).toContain('Pick a coworker')
        await act(async () => document.querySelector<HTMLFormElement>('[data-slot=dialog-content] form')?.requestSubmit())
        expect(senderRouting.onAdd).not.toHaveBeenCalled()
        expect(document.querySelector('[data-slot=dialog-content]')?.textContent).toContain('Pick the coworker who answers them.')
    })
})

describe('WhatsApp Pro, what a coworker reads', () => {
    const CHATS = [
        { id: 'site@g.us', name: 'Chantier Lyon', kind: 'group' as const },
        { id: 'family@g.us', name: 'Famille', kind: 'group' as const },
    ]
    const ACCESS_VIEW: SenderRoutingProps['view'] = { connectionId: 'c1', label: 'Le Comptoir', senders: [], unlisted: { kind: 'everyone' }, access: {}, coworkers: [{ id: 'a-front', address: 'a-front', name: 'Reception' }] }

    const showAccess = (access: Record<string, unknown>, onChange: (agentId: string, access: unknown) => void) =>
        act(() =>
            root.render(
                <WhatsappProDialogView
                    open
                    {...handlers}
                    overview={overview('whatsapp')}
                    screen={{ kind: 'access', connectionId: 'c1', label: 'Le Comptoir', agentId: 'a-front' }}
                    pending={null}
                    error={null}
                    defaultCountry="FR"
                    defaultMethod="qr"
                    onSubmitNumber={noop}
                    onNewCode={noop}
                    onSwitchMethod={noop}
                    senderRouting={{ view: { ...ACCESS_VIEW!, access: { 'a-front': access as never } }, onOpen: noop, onAdd: vi.fn(async () => true), onRouteAgent: noop, onRemove: noop, onUnlisted: noop }}
                    chatAccess={{ chats: CHATS, onOpen: noop, onChange }}
                />
            )
        )
    const OPEN = { chats: null, hidden: [], keywords: [], types: [], readOnly: false }
    const click = (label: string) => act(async () => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)?.click())

    it('hides one chat and leaves every other one, new ones included', async () => {
        const onChange = vi.fn()
        showAccess(OPEN, onChange)
        await click('Hide Famille')
        expect(onChange).toHaveBeenLastCalledWith('a-front', { ...OPEN, hidden: ['family@g.us'] })
    })

    it('gives only the chats shown after Hide all, and every chat back with Show all', async () => {
        const onChange = vi.fn()
        showAccess(OPEN, onChange)
        await click('Hide all')
        expect(onChange).toHaveBeenLastCalledWith('a-front', { ...OPEN, chats: [] })

        showAccess({ ...OPEN, chats: [] }, onChange)
        await click('Show Chantier Lyon')
        expect(onChange).toHaveBeenLastCalledWith('a-front', { ...OPEN, chats: ['site@g.us'] })
        await click('Show all')
        expect(onChange).toHaveBeenLastCalledWith('a-front', OPEN)
    })
})

describe('LinkedIn Pro dialog', () => {
    const show = (screen: Parameters<typeof LinkedinProDialogView>[0]['screen']) =>
        act(() =>
            root.render(
                <LinkedinProDialogView open {...handlers} overview={overview('linkedin')} screen={screen} pending={null} error={null} defaultCountry="FR" onSubmitCredentials={noop} onSubmitCode={noop} onResend={noop} />
            )
        )

    it('goes back from the header on the sign-in step', () => {
        show({ kind: 'connect', reconnect: null })
        expect(title()).toContain('Connect LinkedIn')
        expect(backButtons().map(button => button.getAttribute('aria-label'))).toEqual(['Back to LinkedIn Pro'])
    })

    it('goes back to the sign-in from the second step', () => {
        show({ kind: 'checkpoint', connectionId: 'c1', checkpointType: 'sms', sentTo: 'phone number ending with 23' })
        expect(title()).toContain('Confirm it is you')
        expect(backButtons().map(button => button.getAttribute('aria-label'))).toEqual(['Back to Connect LinkedIn'])
    })

    // The workspace menu's Add-ons offers one more account: the app is presented again, its accounts aside.
    it('opens on the presentation when asked, with an account already connected', () => {
        const connected = { ...overview('linkedin'), connections: [{ id: 'c1', label: 'Léa', status: 'connected' as const, pauseReason: null, pausedUntil: null, createdAt: '2026-12-01T00:00:00Z', agents: [] }], accountCount: 1 }
        const showConnected = (intro: boolean) =>
            act(() =>
                root.render(
                    <LinkedinProDialogView open {...handlers} intro={intro} overview={connected} screen={{ kind: 'accounts' }} pending={null} error={null} defaultCountry="FR" onSubmitCredentials={noop} onSubmitCode={noop} onResend={noop} />
                )
            )
        showConnected(false)
        expect(title()).toBe('LinkedIn Pro')
        showConnected(true)
        expect(header()).toBeNull()
        expect(document.querySelector('[data-slot=dialog-content] h2')?.textContent).toBe('LinkedIn Pro')
    })
})

// Slots given back run on once an account fills one: the person agrees to it first (RER-2054).
describe('A slot set to end on a lifetime workspace', () => {
    const ending: AppsOverview = { ...overview('linkedin'), slotPriceCents: 900, lifetime: true, slotsEndAt: '2027-01-03T12:00:00Z', resumes: { slots: 1, priceCents: 900 } }
    const connection = { id: 'c1', label: 'Léa', status: 'connected' as const, pauseReason: null, pausedUntil: null, createdAt: '2026-12-01T00:00:00Z', agents: [] }
    const accounts: AppsOverview = { ...ending, stripeSlots: 2, heldSlots: 2, resumes: { slots: 2, priceCents: 1800 }, connections: [connection], accountCount: 1 }
    const show = (shown: AppsOverview, onConnectStart: () => void) =>
        act(() =>
            root.render(
                <LinkedinProDialogView open {...handlers} onConnectStart={onConnectStart} overview={shown} screen={{ kind: 'accounts' }} pending={null} error={null} defaultCountry="FR" onSubmitCredentials={noop} onSubmitCode={noop} onResend={noop} />
            )
        )
    const confirmation = () => document.querySelector('[data-slot=alert-dialog-content]')
    const click = (label: string) =>
        act(async () => {
            const buttons = [...document.querySelectorAll<HTMLButtonElement>(confirmation() ? '[data-slot=alert-dialog-content] button' : '[data-slot=dialog-content] button')]
            const button = buttons.find(each => each.textContent?.includes(label))
            if (!button) throw new Error(`No button "${label}" among: ${buttons.map(each => each.textContent).join(' | ')}`)
            button.click()
        })

    it.each([
        ['from the presentation', ending, 'Connect LinkedIn', 'Keep your slot?', '$9/mo'],
        ['from the free place of the list', accounts, 'Free slot', 'Keep your 2 slots?', '$18/mo'],
    ])('asks before it runs on, %s', async (_, shown, entry, title, price) => {
        const onConnectStart = vi.fn()
        show(shown, onConnectStart)

        await click(entry)
        expect(confirmation()?.textContent).toContain(title)
        expect(confirmation()?.textContent).toContain(price)
        expect(onConnectStart).not.toHaveBeenCalled()

        await click('Cancel')
        expect(confirmation()).toBeNull()
        expect(onConnectStart).not.toHaveBeenCalled()

        await click(entry)
        await click('Keep and connect')
        expect(onConnectStart).toHaveBeenCalledTimes(1)
    })

    it('connects at once when a slot of the store covers the account', async () => {
        const onConnectStart = vi.fn()
        show({ ...ending, resumes: null }, onConnectStart)
        await click('Connect LinkedIn')
        expect(confirmation()).toBeNull()
        expect(onConnectStart).toHaveBeenCalledTimes(1)
    })
})

// A workspace on its trial may never have seen what the plan costs: every price of a slot names the
// plan it comes on top of, or "$9 after the trial" reads as the whole bill (RER-1255).
describe('A paid app during the workspace trial', () => {
    const trial = (slug: AppsOverview['slug']): AppsOverview => ({ ...overview(slug), stripeSlots: 0, slotPriceCents: 900, workspaceTrialing: true, allowance: 'workspace_trial_slot' })
    const connection = { id: 'c1', label: 'Léa', status: 'connected' as const, pauseReason: null, pausedUntil: null, createdAt: '2026-12-01T00:00:00Z', agents: [] }
    const showLinkedin = (screen: Parameters<typeof LinkedinProDialogView>[0]['screen'], shown: AppsOverview) =>
        act(() =>
            root.render(
                <LinkedinProDialogView open {...handlers} overview={shown} screen={screen} pending={null} error={null} defaultCountry="FR" onSubmitCredentials={noop} onSubmitCode={noop} onResend={noop} />
            )
        )
    const text = () => document.body.textContent ?? ''

    it('adds the slot to the plan and names the plan on the intro', () => {
        showLinkedin({ kind: 'accounts' }, trial('linkedin'))
        expect(text()).toContain('$0 during your trial')
        expect(text()).toContain('Then $9/mo per account, on top of your Pro plan ($29/mo)')
    })

    it('names the plan on the sign-in step', () => {
        showLinkedin({ kind: 'connect', reconnect: null }, trial('linkedin'))
        expect(text()).toContain('$0 during your trial, then $9/mo + Pro plan ($29/mo)')
    })

    it('says the slot leaves with the account it is disconnected from', () => {
        showLinkedin({ kind: 'accounts' }, { ...trial('linkedin'), stripeSlots: 1, allowance: 'buy_slot', connections: [connection], accountCount: 1 })
        act(() => document.querySelector<HTMLElement>('[aria-label="Disconnect Léa"]')!.click())
        expect(text()).toContain('Its trial slot leaves your plan.')
        expect(text()).not.toContain('until you remove it from Billing')
    })

    it('names the plan under the accounts, over a yearly plan too', () => {
        showLinkedin({ kind: 'accounts' }, { ...trial('linkedin'), interval: 'yearly', slotPriceCents: 10800, planPriceCents: 27600, stripeSlots: 1, allowance: 'buy_slot', connections: [connection], accountCount: 1 })
        expect(text()).toContain('$0 during your trial, then $108/yr each on top of your Pro plan ($276/yr)')
    })

    it('says the same for WhatsApp Pro', () => {
        act(() =>
            root.render(
                <WhatsappProDialogView open {...handlers} overview={trial('whatsapp')} screen={{ kind: 'accounts' }} pending={null} error={null} defaultCountry="FR" defaultMethod="qr" onSubmitNumber={noop} onNewCode={noop} onSwitchMethod={noop} />
            )
        )
        expect(text()).toContain('Then $9/mo per account, on top of your Pro plan ($29/mo)')
    })

    // A lifetime workspace on the trial of its slots subscription reads the same allowance, with no Pro plan.
    describe('of a lifetime workspace', () => {
        const lifetimeTrial = (slug: AppsOverview['slug']): AppsOverview => ({ ...trial(slug), lifetime: true })
        const showWhatsapp = (screen: Parameters<typeof WhatsappProDialogView>[0]['screen']) =>
            act(() =>
                root.render(
                    <WhatsappProDialogView open {...handlers} overview={lifetimeTrial('whatsapp')} screen={screen} pending={null} error={null} defaultCountry="FR" defaultMethod="qr" onSubmitNumber={noop} onNewCode={noop} onSwitchMethod={noop} />
                )
            )

        it('bills the slot monthly on the intro, without a Pro plan', () => {
            showWhatsapp({ kind: 'accounts' })
            expect(text()).toContain('Then $9/mo per account, billed monthly')
            expect(text()).not.toContain('Pro plan')
        })

        it('names no Pro plan on the sign-in step', () => {
            showWhatsapp({ kind: 'connect', reconnect: null })
            expect(text()).toContain('$0 during your trial, then $9/mo')
            expect(text()).not.toContain('Pro plan')
        })
    })

    it('keeps the price of a paid workspace as it was', () => {
        showLinkedin({ kind: 'accounts' }, { ...overview('linkedin'), slotPriceCents: 900, stripeSlots: 2, allowance: 'buy_slot', connections: [connection], accountCount: 1 })
        expect(text()).toContain('$9/mo each, billed with your plan')
        expect(text()).not.toContain('Pro plan')
    })
})

describe('Slack dialog', () => {
    const connection = { id: 'c1', label: 'Léa', status: 'connected' as const, pauseReason: null, pausedUntil: null, createdAt: '2026-12-01T00:00:00Z', agents: [{ id: 'agent-1', name: 'Léa' }] }

    async function showSlack(shown: AppsOverview) {
        const { SlackProDialogView } = await import('./SlackProDialogView')
        act(() =>
            root.render(
                <SlackProDialogView
                    open
                    {...handlers}
                    overview={shown}
                    teamName="Acme"
                    tokenReady
                    candidates={[]}
                    screen={{ kind: 'accounts' }}
                    pending={null}
                    error={null}
                    onRenewToken={noop}
                    onSubmitToken={noop}
                    onPick={noop}
                />
            )
        )
        return document.body.textContent ?? ''
    }

    it('names no price and no slot, before the first coworker and after', async () => {
        expect(await showSlack(overview('slack'))).not.toMatch(/\$|slot/i)
        const listed = await showSlack({ ...overview('slack'), connections: [connection], accountCount: 1 })
        expect(listed).toContain('Add another coworker')
        expect(listed).not.toMatch(/\$|slot/i)
    })

    it('says what taking a coworker out does', async () => {
        await showSlack({ ...overview('slack'), managed: true, connections: [connection], accountCount: 1 })
        await act(async () => document.querySelector<HTMLButtonElement>('button[aria-label="Disconnect Léa"]')?.click())
        expect(document.body.textContent).toContain('It leaves your Slack right away.')
    })
})
