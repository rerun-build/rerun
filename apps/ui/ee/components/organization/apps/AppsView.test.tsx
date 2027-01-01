// @vitest-environment happy-dom
import { RERUN_BRAND, type Brand } from '@rerun/contracts'
import { MotionGlobalConfig } from 'motion/react'
import { act } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { button, mountsConsoleView, render, text } from '../console-view.harness'
import type { AppsSetupStep, AppsState } from './types'

const actions = vi.hoisted(() => ({ buyAppsPackAction: vi.fn(), loadOrganizationAppsAction: vi.fn(), requestAppsPackAction: vi.fn() }))
const track = vi.hoisted(() => vi.fn())
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }))
vi.mock('@number-flow/react', () => ({ default: ({ value }: { value: number }) => String(value) }))
vi.mock('@/ee/actions/organization-apps.actions', () => actions)
vi.mock('@rerun/analytics/client', async original => ({ ...(await original<object>()), track }))
vi.mock('sonner', () => ({ toast }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }), usePathname: () => '/organization/apps', useSearchParams: () => new URLSearchParams() }))
vi.mock('../ConsoleProvider', () => ({ useConsole: () => ({ brand: BRAND }), useWriteBlock: () => null }))

const BRAND: Brand = { ...RERUN_BRAND, organizationId: 'o1', name: 'Nordlys' }

const { AppsView } = await import('./AppsView')
const { AppsScreen } = await import('../AppsScreen')

mountsConsoleView()

type Props = Parameters<typeof AppsView>[0]

const OFFER: AppsState = { kind: 'offer', manual: false }
const step = (overrides: Partial<AppsSetupStep> = {}): AppsSetupStep => ({ id: 'duns', owner: 'you', platforms: ['ios'], doneAt: null, guideUrl: null, ...overrides })
const owned = (overrides: Partial<Extract<AppsState, { kind: 'owned' }>> = {}): AppsState => ({ kind: 'owned', pack: 'mobile', renewsAt: '2027-12-01T12:00:00.000Z', endsAt: null, steps: [step()], apps: [{ platform: 'ios', status: 'preparing', version: null, url: null }], usage: { installs: 12, active7d: 4 }, setupEmail: null, ...overrides })

async function show(overrides: Partial<Props> = {}) {
    const onBuy = vi.fn()
    await render(<AppsView state={OFFER} brand={BRAND} brandHref="/organization/brand" block={null} asked={false} pending={null} onBuy={onBuy} {...overrides} />)
    return onBuy
}
const click = (name: string) => act(async () => button(name)!.click())
const pick = (name: string) => act(async () => [...document.querySelectorAll<HTMLElement>('[role="radio"]')].find(option => option.textContent?.startsWith(name))!.click())

beforeEach(() => {
    MotionGlobalConfig.skipAnimations = true
    vi.clearAllMocks()
    actions.loadOrganizationAppsAction.mockResolvedValue({ ok: true, apps: OFFER })
})

describe('the offer of the apps', () => {
    it('shows every pack at its price, what comes after, and buys the one picked', async () => {
        const onBuy = await show()
        expect(text()).toContain('$5,400 / year')
        expect(text()).toContain('Taxes excluded.')
        expect(text()).toContain('From purchase to the stores')
        expect(text()).toContain('Your clients install Nordlys from the App Store')
        await click('Buy')
        expect(onBuy).toHaveBeenCalledExactlyOnceWith('pack', 'yearly', 'usd')
        expect(track).toHaveBeenCalledWith('org_apps_viewed', { pack: null })
        expect(track).toHaveBeenCalledWith('org_apps_buy_clicked', { pack: 'pack', interval: 'yearly', by_hand: false })
    })

    it('says the setup and the commitment of a monthly pack', async () => {
        const onBuy = await show()
        expect(text()).not.toContain('commitment')
        await pick('Monthly')
        expect(text()).toContain('$450 / month')
        expect(text()).toContain('Setup $1,000, billed once with the first month')
        expect(text()).toContain('12-month commitment, then month to month')
        await click('Buy')
        expect(onBuy).toHaveBeenCalledExactlyOnceWith('pack', 'monthly', 'usd')
    })

    it('writes to the team about the organization', async () => {
        await show()
        expect(document.querySelector('a[href^="mailto:"]')?.getAttribute('href')).toBe('mailto:help@rerun.build?subject=Nordlys%20apps')
    })

    it('sells nothing to someone who may not buy, its button still there', async () => {
        const onBuy = await show({ block: 'suspended' })
        expect(button('Buy')!.disabled).toBe(false)
        await click('Buy')
        expect(onBuy).not.toHaveBeenCalled()
    })

    it('is asked for when Rerun bills by hand, once', async () => {
        const onBuy = await show({ state: { kind: 'offer', manual: true } })
        await click('Ask us')
        expect(onBuy).toHaveBeenCalledOnce()
        await show({ state: { kind: 'offer', manual: true }, asked: true })
        expect(button('Request sent')!.disabled).toBe(true)
    })
})

describe('the apps once bought', () => {
    it('shows where they stand and when they renew, without the offer', async () => {
        await show({ state: owned() })
        expect(text()).toContain('Your apps are on their way')
        expect(text()).toContain('Mobile apps')
        expect(text()).toContain('Renews on')
        expect(button('Buy')).toBeUndefined()
        expect(track).toHaveBeenCalledWith('org_apps_viewed', { pack: 'mobile' })
    })

    it('says when they stop, and that they are ready once every step is done', async () => {
        await show({ state: owned({ endsAt: '2027-06-01T12:00:00.000Z', steps: [step({ doneAt: '2026-12-01T12:00:00.000Z' })] }) })
        expect(text()).toContain('Ends on')
        expect(text()).not.toContain('Renews on')
        expect(text()).toContain('Your apps are ready')
    })
})

describe('the page', () => {
    it('never shows the offer while the payment just made is on its way', async () => {
        await render(<AppsScreen initial={{ apps: OFFER }} paid />)
        expect(button('Buy')).toBeUndefined()
    })

    it('says why a purchase could not start, and lets it be tried again', async () => {
        actions.buyAppsPackAction.mockResolvedValue({ ok: false, code: 'generic' })
        await render(<AppsScreen initial={{ apps: OFFER }} paid={false} />)
        await click('Buy')
        expect(actions.buyAppsPackAction).toHaveBeenCalledExactlyOnceWith('pack', 'yearly', 'usd')
        expect(toast.error).toHaveBeenCalledOnce()
        expect(button('Buy')!.disabled).toBe(false)
    })

    it('tells the team once', async () => {
        const manual = { kind: 'offer', manual: true } as const
        actions.requestAppsPackAction.mockResolvedValue({ ok: true })
        actions.loadOrganizationAppsAction.mockResolvedValue({ ok: true, apps: manual })
        await render(<AppsScreen initial={{ apps: manual }} paid={false} />)
        await click('Ask us')
        expect(actions.requestAppsPackAction).toHaveBeenCalledExactlyOnceWith('pack', 'yearly')
        expect(button('Request sent')!.disabled).toBe(true)
        expect(actions.buyAppsPackAction).not.toHaveBeenCalled()
    })
})
