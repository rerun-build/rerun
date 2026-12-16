// @vitest-environment happy-dom
import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'

import { mountsConsoleView, button, buttons, render, text } from '../console-view.harness'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }), usePathname: () => '/organization', useSearchParams: () => new URLSearchParams() }))

// NumberFlow draws in a custom element happy-dom cannot run: the figure alone is enough here.
vi.mock('@number-flow/react', () => ({ default: ({ value, format, locales }: { value: number; format?: Intl.NumberFormatOptions; locales?: string }) => <span>{new Intl.NumberFormat(locales, format).format(value)}</span> }))

// Pinned, so the quote shows with or without Rerun Cloud's folder.
vi.mock('@rerun/cloud/testimonials', () => ({
    WHITE_LABEL_TESTIMONIAL: { id: 'agency', quote: 'Our clients think we built it.', author: 'Ada Lane', role: 'Founder', company: 'Lane Studio' },
    testimonialCopy: (testimonial: { quote: string; role: string }) => testimonial,
}))

const actions = vi.hoisted(() => ({ checkOrganizationSlugAction: vi.fn(), startOrganizationAction: vi.fn(), readOrganizationCheckoutAction: vi.fn() }))
vi.mock('@/ee/actions/organization-billing.actions', () => actions)

const analytics = vi.hoisted(() => ({ identifyPerson: vi.fn(), track: vi.fn(), getCookie: vi.fn() }))
vi.mock('@rerun/analytics/client', () => analytics)

const { StartView } = await import('./StartView')
const { StartDoneScreen, StartDoneView, StartScreen } = await import('./StartScreens')

mountsConsoleView()
const input = (id: string) => document.getElementById(id) as HTMLInputElement
// A stop of the bar reads its count, then its price: `10$15`.
const stop = (count: number) => buttons().find(candidate => new RegExp(`^${count}\\D`).test(candidate.textContent ?? ''))
const slider = () => document.querySelector('[role="slider"]')!

// React listens to the native setter, not to `value =`.
function type(element: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    setter.call(element, value)
    element.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('the white label sign-up', () => {
    const start = (overrides: Partial<Parameters<typeof StartView>[0]> = {}) => {
        const onCheckSlug = vi.fn(async (slug: string) => (slug === 'nordlys' ? ('taken' as const) : ('available' as const)))
        const onStart = vi.fn(async () => ({ ok: true as const }))
        return { onCheckSlug, onStart, rendered: render(<StartView initial={{ name: '', slug: '', workspaces: 10, trial: true }} canceled={false} rootDomain="rerun.work" email="founder@studio.test" closeHref="/" onCheckSlug={onCheckSlug} onStart={onStart} {...overrides} />) }
    }

    it('prices every workspace at the total, as the count moves', async () => {
        await start().rendered
        expect(text()).toContain('$15')
        expect(text()).toContain('$150')
        expect(text()).not.toContain('Talk to our team')
        await act(async () => stop(60)!.click())
        expect(slider().getAttribute('aria-valuetext')).toBe('60 workspaces')
        expect(text()).toContain('$600')
        expect(text()).toContain('Talk to our team')
        expect(button('One workspace more')!.disabled).toBe(true)
        await act(async () => button('One workspace less')!.click())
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
        expect(text()).toContain('You save $50 a month')
        expect(text()).toContain('Our clients think we built it.')
        expect(text()).toContain('Founder · Lane Studio')
        await act(async () => type(input('white-label-name'), 'Atelier Bleu'))
        expect(text()).toContain('atelier-bleu.rerun.work')
        await act(async () => stop(5)!.click())
        expect(text()).not.toContain('You save')
    })

    it('makes the address from the name, checks it, and pays only once everything is right', async () => {
        vi.useFakeTimers()
        const { onCheckSlug, onStart, rendered } = start()
        await rendered
        const submit = () => buttons().filter(candidate => candidate.textContent === 'Start my free trial')
        expect(submit().every(candidate => candidate.disabled)).toBe(true)

        await act(async () => type(input('white-label-name'), 'Nordlys'))
        expect(input('white-label-slug').value).toBe('nordlys')
        expect(document.querySelector('[role="status"]')).not.toBeNull()
        await act(async () => vi.advanceTimersByTimeAsync(400))
        expect(onCheckSlug).toHaveBeenLastCalledWith('nordlys')
        expect(document.querySelector('[role="status"]')).toBeNull()
        expect(text()).toContain('Already taken')

        await act(async () => type(input('white-label-slug'), 'nordlys-studio'))
        await act(async () => vi.advanceTimersByTimeAsync(400))
        expect(document.querySelector('[aria-label="Available"]')).not.toBeNull()
        expect(text()).not.toContain('Available')
        expect(submit().every(candidate => candidate.disabled)).toBe(true)

        await act(async () => (document.querySelector('[role="checkbox"]') as HTMLButtonElement).click())
        expect(submit().some(candidate => !candidate.disabled)).toBe(true)
        await act(async () => (document.getElementById('white-label-start') as HTMLFormElement).requestSubmit())
        expect(onStart).toHaveBeenCalledExactlyOnceWith({ name: 'Nordlys', slug: 'nordlys-studio', workspaces: 10, trial: true })
    })

    it('offers the free trial, nothing due today, or the first month for a card that had one', async () => {
        await start().rendered
        expect(text()).toContain('Start my free trial')
        expect(text()).toContain('Due today')
        expect(text()).toContain('Free for 5 days with 1 client workspace')

        await start({ initial: { name: 'Studio', slug: 'studio', workspaces: 10, trial: false } }).rendered
        expect(text()).toContain('Continue to payment')
        expect(text()).not.toContain('Due today')
    })

    it('says a card that had its trial charged nothing, and leads to subscribing', async () => {
        await render(<StartDoneView state="trialUsed" retryHref="/organization/start?workspaces=12&trial=0" closeHref="/" />)
        expect(text()).toContain('This card already had a free trial')
        expect(document.querySelector('a[href="/organization/start?workspaces=12&trial=0"]')?.textContent).toBe('Subscribe')
    })

    it('says a canceled payment charged nothing, and keeps what was chosen', async () => {
        await start({ canceled: true, initial: { name: 'Studio Nova', slug: 'studio-nova', workspaces: 20, trial: true } }).rendered
        expect(text()).toContain('Payment canceled')
        expect(input('white-label-name').value).toBe('Studio Nova')
        expect(slider().getAttribute('aria-valuetext')).toBe('20 workspaces')
    })

    it('says a refusal from the server, and lets the agency try again', async () => {
        vi.useFakeTimers()
        const onStart = vi.fn(async () => ({ ok: false as const, error: 'taken', code: 'organizationSlugTaken' as const }))
        await start({ onStart, initial: { name: 'Studio', slug: 'studio', workspaces: 10, trial: true } }).rendered
        await act(async () => vi.advanceTimersByTimeAsync(400))
        expect(document.querySelector('[aria-label="Available"]')).not.toBeNull()
        await act(async () => (document.querySelector('[role="checkbox"]') as HTMLButtonElement).click())
        await act(async () => (document.getElementById('white-label-start') as HTMLFormElement).requestSubmit())
        expect(text()).toContain('This address is already taken.')
    })

    it('names the person and tells the funnel the form was seen, then sent', async () => {
        vi.useFakeTimers()
        analytics.getCookie.mockReturnValue('email')
        actions.checkOrganizationSlugAction.mockResolvedValue({ ok: true, availability: 'available' })
        actions.startOrganizationAction.mockResolvedValue({ ok: false, error: 'taken', code: 'organizationSlugTaken' })
        await render(<StartScreen initial={{ name: 'Studio', slug: 'studio', workspaces: 12, trial: true }} canceled={false} rootDomain="rerun.work" email="founder@studio.test" closeHref="/" />)
        expect(analytics.identifyPerson).toHaveBeenCalledWith('founder@studio.test', expect.objectContaining({ email: 'founder@studio.test' }))
        expect(analytics.track).toHaveBeenCalledWith('white_label_start_viewed', { account: 'created' })
        await act(async () => vi.advanceTimersByTimeAsync(400))
        await act(async () => (document.querySelector('[role="checkbox"]') as HTMLButtonElement).click())
        await act(async () => (document.getElementById('white-label-start') as HTMLFormElement).requestSubmit())
        expect(analytics.track).toHaveBeenCalledWith('white_label_start_submitted', { workspaces: 12, trial: true }, { leavingPage: true })
        expect(actions.startOrganizationAction).toHaveBeenCalled()
    })

    it('tells an account that was already signed in apart from one born on the way', async () => {
        vi.clearAllMocks()
        analytics.getCookie.mockReturnValue(undefined)
        await render(<StartScreen initial={{ name: '', slug: '', workspaces: 10, trial: true }} canceled={false} rootDomain={null} email={null} closeHref="/" />)
        expect(analytics.identifyPerson).not.toHaveBeenCalled()
        expect(analytics.track).toHaveBeenCalledWith('white_label_start_viewed', { account: 'signed_in' })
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
