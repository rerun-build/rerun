// @vitest-environment happy-dom
import { act, type ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { mountsConsoleView, button, buttons, render, text } from '../console-view.harness'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }), usePathname: () => '/organization', useSearchParams: () => new URLSearchParams() }))

// NumberFlow draws in a custom element happy-dom cannot run: the figure alone is enough here.
vi.mock('@number-flow/react', () => ({ default: ({ value, format, locales }: { value: number; format?: Intl.NumberFormatOptions; locales?: string }) => <span>{new Intl.NumberFormat(locales, format).format(value)}</span> }))

// Pinned, so the quote shows with or without Rerun Cloud's folder.
vi.mock('@rerun/cloud/testimonials', () => ({
    WHITE_LABEL_TESTIMONIAL: { id: 'agency', quote: 'Our clients think we built it.', author: 'Ada Lane', role: 'Founder', company: 'Lane Studio' },
    testimonialCopy: (testimonial: { quote: string; role: string }) => testimonial,
}))

// happy-dom cancels motion's animations between steps, and each cancel is an unhandled rejection: the
// steps swap at once here.
vi.mock('@rerun/ui/steps', async importOriginal => ({ ...(await importOriginal<object>()), StepTransition: ({ children }: { children: ReactNode }) => <>{children}</> }))

// The app drawn in the brand step's preview reaches the board's stores: the fields are what is tested here.
vi.mock('../preview/AppPreview', () => ({ AppPreview: () => <div data-app-preview /> }))
vi.mock('../preview/AuthPreview', () => ({ AuthPreview: () => <div data-auth-preview /> }))
vi.mock('../preview/PhonePreview', () => ({ PhonePreview: () => <div data-phone-preview /> }))

const actions = vi.hoisted(() => ({ startOrganizationAction: vi.fn(), acceptOrganizationTermsAction: vi.fn(), readOrganizationCheckoutAction: vi.fn() }))
vi.mock('@/ee/actions/organization-billing.actions', () => actions)

// The card fields are Stripe's: the page only needs the session's confirm and its amounts, $165 with the
// tax. A new object on every call, as Stripe's own hook does.
const stripe = vi.hoisted(() => {
    const confirm = vi.fn()
    const amount = (minorUnitsAmount: number) => ({ minorUnitsAmount, amount: '' })
    return { confirm, session: { total: { total: amount(16500) }, recurring: { dueNext: { total: amount(16500) }, trial: { trialEnd: Date.UTC(2026, 11, 22) / 1000 } } } }
})
vi.mock('@stripe/react-stripe-js/checkout', () => ({ useCheckout: () => ({ type: 'success', checkout: { ...stripe.session, confirm: stripe.confirm } }) }))
vi.mock('@/ee/components/dialogs/billing/StripeCheckout', () => ({
    StripeCheckoutProvider: ({ clientSecret, children }: { clientSecret: string; children: ReactNode }) => <div data-client-secret={clientSecret}>{children}</div>,
    StripePaymentFields: () => <div data-stripe-fields />,
    StripePaymentFieldsSkeleton: () => <div data-stripe-skeleton />,
}))

const analytics = vi.hoisted(() => ({ identifyPerson: vi.fn(), track: vi.fn(), getCookie: vi.fn(), readAttribution: vi.fn(() => ({ first: {}, last: {} })), setSharedCookie: vi.fn(), deleteSharedCookie: vi.fn() }))
vi.mock('@rerun/analytics/client', () => analytics)

const { StartView } = await import('./StartView')
const { StartDoneScreen, StartDoneView, StartScreen } = await import('./StartScreens')

mountsConsoleView()
const input = (id: string) => document.getElementById(id) as HTMLInputElement
// A stop of the bar reads its count, then its price: `10$19`.
const stop = (count: number) => buttons().find(candidate => new RegExp(`^${count}\\D`).test(candidate.textContent ?? ''))
const slider = () => document.querySelector('[role="slider"]')!
const submitForm = () => act(async () => (document.getElementById('white-label-start') as HTMLFormElement).requestSubmit())
// The details, then the brand step: two steps to the payment.
const continueToPayment = async () => {
    await submitForm()
    await submitForm()
}
const pickLogo = (file: File) =>
    act(async () => {
        const picker = document.querySelector('input[type="file"]') as HTMLInputElement
        Object.defineProperty(picker, 'files', { value: [file], configurable: true })
        picker.dispatchEvent(new Event('change', { bubbles: true }))
    })
const tickTerms = () => act(async () => (document.querySelector('[role="checkbox"]') as HTMLButtonElement).click())
const ctas = (label: string) => buttons().filter(candidate => candidate.textContent === label)

// React listens to the native setter, not to `value =`.
function type(element: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    setter.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('the white label sign-up', () => {
    const start = (overrides: Partial<Parameters<typeof StartView>[0]> = {}) => {
        const onContinue = vi.fn(async () => ({ ok: true as const }))
        const onAcceptTerms = vi.fn(async () => ({ ok: true as const }))
        const onStart = vi.fn(async () => ({ ok: true as const }))
        return {
            onContinue,
            onAcceptTerms,
            onStart,
            rendered: render(
                <StartView
                    initial={{ name: '', workspaces: 10, trial: true }}
                    rootDomain="rerun.work"
                    email="founder@studio.test"
                    closeHref="/"
                    payment={<div data-payment />}
                    charge={{ todayCents: 19000, nextCents: 19000, trialEnd: null }}
                    onContinue={onContinue}
                    onAcceptTerms={onAcceptTerms}
                    onStart={onStart}
                    {...overrides}
                />,
            ),
        }
    }

    it('prices every workspace at the total, as the count moves', async () => {
        await start().rendered
        expect(text()).toContain('$19')
        expect(text()).toContain('$190')
        expect(text()).not.toContain('Talk to our team')
        await act(async () => stop(60)!.click())
        expect(slider().getAttribute('aria-valuetext')).toBe('60 workspaces')
        expect(text()).toContain('$840')
        expect(text()).toContain('Talk to our team')
        await act(async () => button('One workspace more')!.click())
        expect(text()).toContain('$854')
        for (let press = 0; press < 2; press++) await act(async () => button('One workspace less')!.click())
        expect(slider().getAttribute('aria-valuetext')).toBe('59 workspaces')
        await act(async () => stop(5)!.click())
        expect(button('One workspace less')!.disabled).toBe(true)
        expect(text()).toContain('$100')
        slider().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
        await act(async () => undefined)
        expect(slider().getAttribute('aria-valuetext')).toBe('6 workspaces')
        for (let press = 0; press < 3; press++) await act(async () => slider().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true })))
        expect(slider().getAttribute('aria-valuetext')).toBe('9 workspaces')
        for (let press = 0; press < 3; press++) await act(async () => slider().dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })))
        expect(slider().getAttribute('aria-valuetext')).toBe('6 workspaces')
    })

    it('shows the agency its own brand on the price, and what it saves', async () => {
        vi.useFakeTimers()
        await start().rendered
        expect(text()).toContain('nordlys-studio.rerun.work')
        expect(text()).toContain('You save $10 a month')
        expect(text()).toContain('Our clients think we built it.')
        expect(text()).toContain('Founder · Lane Studio')
        await act(async () => type(input('white-label-name'), 'Atelier Bleu'))
        expect(text()).toContain('atelier-bleu.rerun.work')
        await act(async () => stop(5)!.click())
        expect(text()).not.toContain('You save')
    })

    it('makes the address from the name, then pays once the terms are ticked', async () => {
        vi.useFakeTimers()
        const { onContinue, onAcceptTerms, onStart, rendered } = start()
        await rendered
        expect(ctas('Continue').every(candidate => candidate.disabled)).toBe(true)
        expect(document.querySelector('[role="checkbox"]')).toBeNull()

        await act(async () => type(input('white-label-name'), 'Nordlys'))
        expect(document.getElementById('white-label-slug')).toBeNull()
        expect(text()).toContain('nordlys.rerun.work')
        expect(ctas('Continue').some(candidate => !candidate.disabled)).toBe(true)

        await submitForm()
        expect(onContinue).not.toHaveBeenCalled()
        expect(text()).toContain('Make it yours')
        await submitForm()
        const values = { name: 'Nordlys', workspaces: 10, trial: true }
        expect(onContinue).toHaveBeenCalledExactlyOnceWith(values, { color: '#3B6BF6', icon: null }, 'usd')
        expect(text()).toContain('Payment')
        expect(text()).toContain('nordlys.rerun.work · 10 workspaces')
        expect(text()).toContain('Cancel anytime')
        expect(text()).toContain('No charge today')
        expect(text()).toMatch(/Free until .+, then \$190 a month\./)
        expect(ctas('Start my free trial').every(candidate => candidate.disabled)).toBe(true)

        await tickTerms()
        expect(onAcceptTerms).toHaveBeenCalledOnce()
        expect(ctas('Start my free trial').some(candidate => !candidate.disabled)).toBe(true)
        await submitForm()
        expect(onStart).toHaveBeenCalledExactlyOnceWith(values, { email: null })
    })

    it('says what Stripe will charge, tax included, and waits for its fields to load', async () => {
        vi.useFakeTimers()
        const { onStart, rendered } = start({ charge: null, initial: { name: 'Studio', workspaces: 10, trial: false } })
        await rendered
        await act(async () => vi.advanceTimersByTimeAsync(400))
        await continueToPayment()
        await tickTerms()
        expect(text()).toContain('$190 today, then every month.')
        expect(text()).toContain('Cancel anytime')
        expect(text()).not.toContain('No charge today')
        expect(ctas('Subscribe').every(candidate => candidate.disabled)).toBe(true)
        await submitForm()
        expect(onStart).not.toHaveBeenCalled()

        // The same view, once Stripe's session has loaded and the address put the tax in.
        await start({ onStart, charge: { todayCents: 18000, nextCents: 18000, trialEnd: null }, initial: { name: 'Studio', workspaces: 10, trial: false } }).rendered
        expect(text()).toContain('$180 today, then every month.')
        expect(ctas('Subscribe').some(candidate => !candidate.disabled)).toBe(true)
    })

    it('dates the first charge of the trial from Stripe', async () => {
        vi.useFakeTimers()
        await start({ charge: { todayCents: 0, nextCents: 18000, trialEnd: new Date(Date.UTC(2026, 11, 22, 12)) }, initial: { name: 'Studio', workspaces: 10, trial: true } }).rendered
        await act(async () => vi.advanceTimersByTimeAsync(400))
        await continueToPayment()
        expect(text()).toMatch(/Free until .*22.*, then \$180 a month\./)
    })

    it('asks an account without an address for one, and pays with it', async () => {
        vi.useFakeTimers()
        const { onStart, rendered } = start({ email: null, initial: { name: 'Studio', workspaces: 10, trial: true } })
        await rendered
        await act(async () => vi.advanceTimersByTimeAsync(400))
        expect(input('white-label-email')).toBeNull()
        await continueToPayment()
        await tickTerms()
        expect(ctas('Start my free trial').every(candidate => candidate.disabled)).toBe(true)
        await act(async () => type(input('white-label-email'), 'not an address'))
        expect(ctas('Start my free trial').every(candidate => candidate.disabled)).toBe(true)
        await act(async () => type(input('white-label-email'), ' billing@studio.test '))
        expect(ctas('Start my free trial').some(candidate => !candidate.disabled)).toBe(true)
        await submitForm()
        expect(onStart).toHaveBeenCalledExactlyOnceWith({ name: 'Studio', workspaces: 10, trial: true }, { email: 'billing@studio.test' })
    })

    it('keeps the payment mounted on the way back, and asks for the terms again', async () => {
        vi.useFakeTimers()
        await start({ initial: { name: 'Studio', workspaces: 10, trial: true } }).rendered
        await act(async () => vi.advanceTimersByTimeAsync(400))
        await continueToPayment()
        await tickTerms()
        await act(async () => button('Edit')!.click())
        expect(input('white-label-name').value).toBe('Studio')
        expect(document.querySelector('[data-payment]')).not.toBeNull()
        await continueToPayment()
        expect((document.querySelector('[role="checkbox"]') as HTMLButtonElement).getAttribute('aria-checked')).toBe('false')
        await tickTerms()
        await act(async () => button('Back')!.click())
        expect(text()).toContain('Make it yours')
        await submitForm()
        expect((document.querySelector('[role="checkbox"]') as HTMLButtonElement).getAttribute('aria-checked')).toBe('false')
    })

    it('offers the free trial, with nothing due today', async () => {
        await start().rendered
        expect(text()).toContain('Continue')
        expect(text()).toContain('Due today')
        expect(text()).toContain('Free for 5 days with 1 client workspace')
    })

    it('subscribes with the first month paid today for a card that had its trial', async () => {
        vi.useFakeTimers()
        await start({ initial: { name: 'Studio', workspaces: 10, trial: false } }).rendered
        expect(text()).not.toContain('Due today')
        await act(async () => vi.advanceTimersByTimeAsync(400))
        await continueToPayment()
        expect(ctas('Subscribe').length).toBeGreaterThan(0)
        expect(text()).toContain('$190 today, then every month.')
    })

    it('says a card that had its trial charged nothing, and leads to subscribing', async () => {
        await render(<StartDoneView state="trialUsed" retryHref="/organization/start?workspaces=12&trial=0" closeHref="/" />)
        expect(text()).toContain('This card already had a free trial')
        expect(document.querySelector('a[href="/organization/start?workspaces=12&trial=0"]')?.textContent).toBe('Subscribe')
    })

    it('fills the form with what the address carries', async () => {
        await start({ initial: { name: 'Studio Nova', workspaces: 20, trial: true } }).rendered
        expect(input('white-label-name').value).toBe('Studio Nova')
        expect(slider().getAttribute('aria-valuetext')).toBe('20 workspaces')
    })

    it('keeps a refusal on the step it came from, and lets the agency try again', async () => {
        vi.useFakeTimers()
        const onContinue = vi.fn(async () => ({ ok: false as const, error: 'taken', code: 'organizationAlreadyOwned' as const }))
        await start({ onContinue, initial: { name: 'Studio', workspaces: 10, trial: true } }).rendered
        await continueToPayment()
        expect(text()).toContain('You already run an organization.')
        expect(text()).toContain('Make it yours')
        expect(document.querySelector('[role="checkbox"]')).toBeNull()
        expect(ctas('Continue').some(candidate => !candidate.disabled)).toBe(true)
    })

    it('gives the logo and the colour picked on the brand step to the payment', async () => {
        vi.useFakeTimers()
        vi.stubGlobal('createImageBitmap', vi.fn(async () => ({ width: 512, height: 512 })))
        const { onContinue, rendered } = start({ initial: { name: 'Studio', workspaces: 10, trial: true } })
        await rendered
        await submitForm()
        const logo = new File(['png'], 'logo.png', { type: 'image/png' })
        await pickLogo(logo)
        expect(text()).toContain('Replace')
        await act(async () => button('#7C3AED')!.click())
        await submitForm()
        expect(onContinue).toHaveBeenCalledExactlyOnceWith({ name: 'Studio', workspaces: 10, trial: true }, { color: '#7C3AED', icon: logo }, 'usd')
        expect(text()).toContain('Payment')
        expect(document.querySelector('img[src^="blob:"]')).not.toBeNull()
        vi.unstubAllGlobals()
    })

    it('holds the way back while the payment is being prepared', async () => {
        vi.useFakeTimers()
        const onContinue = vi.fn(() => new Promise<never>(() => {}))
        await start({ onContinue, initial: { name: 'Studio', workspaces: 10, trial: true } }).rendered
        await continueToPayment()
        expect(onContinue).toHaveBeenCalledOnce()
        expect(button('Back')!.disabled).toBe(true)
    })

    it('refuses a logo it cannot use, and goes on without one or without a colour', async () => {
        vi.useFakeTimers()
        const { onContinue, rendered } = start({ initial: { name: 'Studio', workspaces: 10, trial: true } })
        await rendered
        await submitForm()
        await pickLogo(new File(['gif'], 'logo.gif', { type: 'image/gif' }))
        expect(text()).toContain('Use a PNG, JPEG, SVG or WebP image')
        await act(async () => button('No color')!.click())
        await submitForm()
        expect(onContinue).toHaveBeenCalledExactlyOnceWith({ name: 'Studio', workspaces: 10, trial: true }, { color: null, icon: null }, 'usd')
    })

    it('unticks the terms they could not be recorded, and says a declined card', async () => {
        vi.useFakeTimers()
        const onAcceptTerms = vi.fn(async () => ({ ok: false as const, code: 'checkoutClosed' as const }))
        const onStart = vi.fn(async () => ({ ok: false as const, error: 'Your card was declined.' }))
        await start({ onAcceptTerms, onStart, initial: { name: 'Studio', workspaces: 10, trial: true } }).rendered
        await act(async () => vi.advanceTimersByTimeAsync(400))
        await continueToPayment()
        await tickTerms()
        expect(text()).toContain('This checkout is already closed.')
        expect((document.querySelector('[role="checkbox"]') as HTMLButtonElement).getAttribute('aria-checked')).toBe('false')

        onAcceptTerms.mockResolvedValue({ ok: true } as never)
        await tickTerms()
        await submitForm()
        expect(text()).toContain('Your card was declined.')
        expect(ctas('Start my free trial').some(candidate => !candidate.disabled)).toBe(true)
    })

    it('opens the payment once, records the terms on it, then confirms it in the page', async () => {
        vi.useFakeTimers()
        const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
        actions.startOrganizationAction.mockResolvedValue({ ok: true, clientSecret: 'cs_1_secret', sessionId: 'cs_1' })
        actions.acceptOrganizationTermsAction.mockResolvedValue({ ok: true })
        stripe.confirm.mockResolvedValue({ type: 'success' })
        await render(<StartScreen initial={{ name: 'Studio', workspaces: 12, trial: true }} rootDomain="rerun.work" userId="user-1" signedUpAt={new Date().toISOString()} email="founder@studio.test" closeHref="/" />)
        expect(analytics.identifyPerson).toHaveBeenCalledWith('founder@studio.test', expect.objectContaining({ email: 'founder@studio.test' }))
        expect(analytics.track).toHaveBeenCalledWith('white_label_start_viewed', { account: 'created' })
        expect(document.querySelector('[data-stripe-skeleton]')).not.toBeNull()
        await act(async () => vi.advanceTimersByTimeAsync(400))

        await continueToPayment()
        expect(actions.startOrganizationAction).toHaveBeenCalledOnce()
        const sent = actions.startOrganizationAction.mock.calls[0]![0] as FormData
        expect(Object.fromEntries(sent)).toEqual({ name: 'Studio', workspaces: '12', trial: 'true', currency: 'usd', color: '#3B6BF6' })
        expect(analytics.track).toHaveBeenCalledWith('white_label_start_submitted', { workspaces: 12, trial: true, logo: false, color: 'default' })
        expect(text()).toContain('then $165 a month.')
        expect(document.querySelector('[data-client-secret="cs_1_secret"] [data-stripe-fields]')).not.toBeNull()
        await act(async () => button('Edit')!.click())
        await continueToPayment()
        expect(actions.startOrganizationAction).toHaveBeenCalledOnce()

        await tickTerms()
        expect(actions.acceptOrganizationTermsAction).toHaveBeenCalledExactlyOnceWith('cs_1')
        await submitForm()
        expect(stripe.confirm).toHaveBeenCalledExactlyOnceWith({ redirect: 'if_required' })
        expect(analytics.track.mock.calls.filter(([event]) => event === 'white_label_start_submitted')).toHaveLength(1)
        expect(assign).toHaveBeenCalledWith('/organization/start/done?session_id=cs_1')
        assign.mockRestore()
    })

    it('opens a new payment for other details, and never leaves on a declined card', async () => {
        vi.useFakeTimers()
        vi.clearAllMocks()
        const assign = vi.spyOn(window.location, 'assign').mockImplementation(() => {})
        actions.startOrganizationAction.mockResolvedValueOnce({ ok: true, clientSecret: 'cs_1_secret', sessionId: 'cs_1' }).mockResolvedValueOnce({ ok: true, clientSecret: 'cs_2_secret', sessionId: 'cs_2' })
        actions.acceptOrganizationTermsAction.mockResolvedValue({ ok: true })
        stripe.confirm.mockResolvedValue({ type: 'error', error: { message: 'Your card was declined.' } })
        await render(<StartScreen initial={{ name: 'Studio', workspaces: 12, trial: true }} rootDomain="rerun.work" userId="user-1" signedUpAt={null} email={null} closeHref="/" />)
        await act(async () => vi.advanceTimersByTimeAsync(400))
        await continueToPayment()
        await act(async () => button('Edit')!.click())
        await act(async () => type(input('white-label-name'), 'Studio Nova'))
        await continueToPayment()
        expect(actions.startOrganizationAction).toHaveBeenCalledTimes(2)
        expect(document.querySelector('[data-client-secret="cs_2_secret"]')).not.toBeNull()

        await tickTerms()
        expect(actions.acceptOrganizationTermsAction).toHaveBeenCalledExactlyOnceWith('cs_2')
        await act(async () => type(input('white-label-email'), 'billing@studio.test'))
        await submitForm()
        expect(stripe.confirm).toHaveBeenCalledExactlyOnceWith({ redirect: 'if_required', email: 'billing@studio.test' })
        expect(text()).toContain('Your card was declined.')
        expect(assign).not.toHaveBeenCalled()
        assign.mockRestore()
    })

    it('tells an account that was already signed in apart from one born on the way', async () => {
        vi.clearAllMocks()
        await render(<StartScreen initial={{ name: '', workspaces: 10, trial: true }} rootDomain={null} userId="user-1" signedUpAt={null} email={null} closeHref="/" />)
        expect(analytics.identifyPerson).not.toHaveBeenCalled()
        expect(analytics.track).toHaveBeenCalledWith('white_label_start_viewed', { account: 'signed_in' })
    })

    describe('the account born on the way (RER-1935)', () => {
        const cookies = new Map<string, string>()
        const CAMPAIGN = { utm_source: 'youtube', utm_campaign: 'white-label-launch', utm_content: 'video-1' }
        const born = () => analytics.track.mock.calls.filter(([event]) => event === 'account_created')
        const viewed = () => analytics.track.mock.calls.filter(([event]) => event === 'white_label_start_viewed').map(([, properties]) => properties.account)
        const fbq = vi.fn()
        const affiliateSignup = vi.fn()

        beforeEach(() => {
            vi.clearAllMocks()
            cookies.clear()
            analytics.getCookie.mockImplementation((name: string) => cookies.get(name))
            analytics.setSharedCookie.mockImplementation((name: string, value: string) => void cookies.set(name, value))
            analytics.deleteSharedCookie.mockImplementation((name: string) => void cookies.delete(name))
            analytics.readAttribution.mockReturnValue({ first: CAMPAIGN, last: CAMPAIGN })
            window.fbq = fbq
            window.Affonso = { signup: affiliateSignup }
        })

        afterEach(() => {
            delete window.fbq
            delete window.Affonso
            analytics.readAttribution.mockReturnValue({ first: {}, last: {} })
        })

        let loads = 0
        const arrive = (signedUpAt: string | null) => render(<StartScreen key={++loads} initial={{ name: '', workspaces: 10, trial: true }} rootDomain={null} userId="user-1" signedUpAt={signedUpAt} email="founder@studio.test" closeHref="/" />)

        it('is reported once, with the campaign that brought it', async () => {
            cookies.set('rr_signup_intent', 'google')
            await arrive(new Date().toISOString())
            expect(born()).toEqual([
                [
                    'account_created',
                    { method: 'google', last_utm_source: 'youtube', last_utm_campaign: 'white-label-launch', last_utm_content: 'video-1' },
                    expect.objectContaining({ setOnce: { initial_utm_source: 'youtube', initial_utm_campaign: 'white-label-launch', initial_utm_content: 'video-1' } }),
                ],
            ])
            expect(analytics.identifyPerson.mock.invocationCallOrder[0]).toBeLessThan(analytics.track.mock.invocationCallOrder[0]!)
            expect(analytics.track).toHaveBeenCalledWith('white_label_start_viewed', { account: 'created' })
            expect(fbq).toHaveBeenCalledExactlyOnceWith('track', 'CompleteRegistration', { content_name: 'white_label' }, { eventID: 'reg_user-1' })
            expect(affiliateSignup).toHaveBeenCalledExactlyOnceWith({ email: 'founder@studio.test', externalUserId: 'user-1' })
            expect(cookies.has('rr_signup_at')).toBe(true)
            expect(cookies.has('rr_signup_intent')).toBe(false)

            await arrive(new Date().toISOString())
            expect(born()).toHaveLength(1)
            expect(viewed()).toEqual(['created', 'created'])
        })

        it('is an account that signs in once its sign-up is over an hour old', async () => {
            cookies.set('rr_signup_intent', 'email')
            await arrive(new Date(Date.now() - 61 * 60 * 1000).toISOString())
            expect(viewed()).toEqual(['signed_in'])
        })

        it.each([
            ['was already signed in', {}, 0],
            ['was already reported', { rr_signup_intent: 'email', rr_signup_at: '1' }, 0],
            ['signed up more than an hour ago', { rr_signup_intent: 'email' }, 61 * 60 * 1000],
        ])('is not reported when it %s', async (_case, held, age) => {
            for (const [name, value] of Object.entries(held)) cookies.set(name, value)
            await arrive(new Date(Date.now() - age).toISOString())
            expect(born()).toEqual([])
            expect(fbq).not.toHaveBeenCalled()
            expect(affiliateSignup).not.toHaveBeenCalled()
        })
    })

    it('waits for the organization, then says when it takes long', async () => {
        await render(<StartDoneView state="pending" retryHref="/organization/start" closeHref="/" />)
        expect(text()).toContain('Opening your organization')
        expect(text()).not.toContain('longer than usual')
        await render(<StartDoneView state="slow" retryHref="/organization/start" closeHref="/" />)
        expect(text()).toContain('This is taking longer than usual')
        await render(<StartDoneView state="canceled" retryHref="/organization/start?workspaces=12" closeHref="/" />)
        expect(document.querySelector('a[href="/organization/start?workspaces=12"]')?.textContent).toBe('Back to the form')
    })

    it('stops asking once the check keeps failing, and says to reload', async () => {
        vi.useFakeTimers()
        actions.readOrganizationCheckoutAction.mockResolvedValue({ ok: false, error: 'down' })
        await render(<StartDoneScreen sessionId="cs_1" initial="pending" retryHref="/organization/start" closeHref="/" />)
        await act(async () => vi.advanceTimersByTimeAsync(10_000))
        expect(text()).toContain('We can’t check your organization right now')
        expect(actions.readOrganizationCheckoutAction).toHaveBeenCalledTimes(5)
        await act(async () => vi.advanceTimersByTimeAsync(120_000))
        expect(actions.readOrganizationCheckoutAction).toHaveBeenCalledTimes(5)
    })

    it('asks less often once the organization takes long', async () => {
        vi.useFakeTimers()
        actions.readOrganizationCheckoutAction.mockResolvedValue({ ok: true, state: 'pending' })
        await render(<StartDoneScreen sessionId="cs_1" initial="pending" retryHref="/organization/start" closeHref="/" />)
        await act(async () => vi.advanceTimersByTimeAsync(32_000))
        expect(text()).toContain('This is taking longer than usual')
        const asked = actions.readOrganizationCheckoutAction.mock.calls.length
        await act(async () => vi.advanceTimersByTimeAsync(30_000))
        expect(actions.readOrganizationCheckoutAction).toHaveBeenCalledTimes(asked + 3)
    })
})
