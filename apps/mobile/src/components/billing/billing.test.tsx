import type { StoreBilling } from '@rerun/contracts'
import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { AppState, type AppStateStatus } from 'react-native'

import { AlreadyPro } from '@/components/billing/AlreadyPro'
import type { PlanOffers } from '@/components/billing/bits'
import { modelsLine } from '@/components/billing/ModelsSheet'
import { NoPlanOffer } from '@/components/billing/NoPlanOffer'
import { Paywall } from '@/components/billing/Paywall'
import { ProWelcome } from '@/components/billing/ProWelcome'
import { PurchaseSheet } from '@/components/billing/PurchaseSheet'
import { StorePurchaseSheet } from '@/components/billing/StorePurchaseSheet'
import { SubscriptionScreen, type SubscriptionView } from '@/components/billing/SubscriptionScreen'
import { SubscriptionSettings } from '@/components/billing/SubscriptionSettings'
import { TrialNotice, trialDaysLeft, TrialNoticeView } from '@/components/billing/TrialNotice'
import { NOT_SOLD, SELLING } from '@/store/__fixtures__/store-billing'
import { palette } from '@/theme/tokens'

let mockStoreBilling: StoreBilling | null = null
jest.mock('@/store/useStoreBilling', () => ({ ...jest.requireActual('@/store/useStoreBilling'), useStoreBilling: () => ({ billing: mockStoreBilling, reload: jest.fn() }) }))

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() }, useNavigation: () => ({ getState: () => ({ index: 1 }) }) }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-svg', () => {
    const Shape = () => null
    return { __esModule: true, default: Shape, Svg: Shape, Path: Shape, G: Shape, Circle: Shape, Rect: Shape, Defs: Shape, LinearGradient: Shape, RadialGradient: Shape, Stop: Shape }
})
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: null, me: null, refreshMe: jest.fn() }) }))
jest.mock('@/auth/useCaller', () => ({ useCaller: () => null }))
jest.mock('@/components/buddy/AgentBuddy', () => ({ AgentBuddy: () => null }))
jest.mock('@/components/orb/ForemanOrb', () => ({ ForemanOrb: () => null }))
jest.mock('@/components/ui/BorderBeam', () => ({ BorderBeam: () => null }))
jest.mock('@/components/referral/Confetti', () => {
    const { Text } = jest.requireActual('react-native')
    return { Confetti: ({ burst }: { burst: number }) => <Text>{`burst ${burst}`}</Text> }
})
jest.mock('@/components/ui/GlassStatus', () => ({ GlassStatus: () => null }))
jest.mock('@/components/ui/GlassButton', () => {
    const { Pressable } = jest.requireActual('react-native')
    return { GLASS_BUTTON_SIZE: 44, GlassButton: ({ label, onPress }: { label: string; onPress: () => void }) => <Pressable accessibilityLabel={label} onPress={onPress} /> }
})

// Hermes has none of these: the screens must read without them, as on a phone (RER-992).
const HERMES_MISSING = ['RelativeTimeFormat', 'ListFormat', 'DisplayNames', 'Segmenter'] as const
const saved = Object.fromEntries(HERMES_MISSING.map(name => [name, (Intl as Record<string, unknown>)[name]]))
beforeAll(() => HERMES_MISSING.forEach(name => delete (Intl as Record<string, unknown>)[name]))
afterAll(() => Object.assign(Intl, saved))

const OFFERS: PlanOffers = { monthly: '$29.99', yearly: '$289.99', yearlyPerMonth: '$24.17', yearlySavePercent: 19, trialDays: 3 }

const paywall = (overrides: Partial<Parameters<typeof Paywall>[0]> = {}) => {
    const props = { context: 'onboarding' as const, closable: true, offers: OFFERS, status: 'idle' as const, webCheckout: false, onClose: jest.fn(), onPlanChange: jest.fn(), onModels: jest.fn(), onBuy: jest.fn(), onWeb: jest.fn(), onRestore: jest.fn(), onTerms: jest.fn(), onPrivacy: jest.fn(), ...overrides }
    return props
}

describe('the paywall', () => {
    it('gives the offers way to a retry when the store gave no price for the plan', async () => {
        const onRetry = jest.fn()
        await render(<Paywall {...paywall({ offers: null, unpriced: { onRetry } })} />)
        expect(screen.getByText("Couldn't load the prices")).toBeTruthy()
        expect(screen.queryByRole('radio', { name: /^Monthly/ })).toBeNull()
        await fireEvent.press(screen.getByText('Try again'))
        expect(onRetry).toHaveBeenCalled()
        expect(screen.getByText('Restore')).toBeTruthy()
        expect(screen.queryByText(/^Continue on/)).toBeNull()
    })

    it('sells the monthly plan with its free days first, and the yearly one on a tap', async () => {
        const props = paywall()
        await render(<Paywall {...props} />)
        expect(screen.getByText('$29.99')).toBeTruthy()
        expect(screen.getByText('3 days free')).toBeTruthy()
        expect(screen.getByText('3 days free, then $29.99/month. Cancel anytime.')).toBeTruthy()
        await fireEvent.press(screen.getByText('Start free trial'))
        expect(props.onBuy).toHaveBeenCalledWith('monthly')

        await fireEvent.press(screen.getByRole('radio', { name: /^Yearly/ }))
        expect(props.onPlanChange).toHaveBeenCalled()
        expect(screen.getByText('Renews yearly. Cancel anytime.')).toBeTruthy()
        expect(screen.getByText('$24.17/mo')).toBeTruthy()
        await fireEvent.press(screen.getByText('Subscribe'))
        expect(props.onBuy).toHaveBeenLastCalledWith('yearly')
    })

    it('reads each offer whole to VoiceOver', async () => {
        await render(<Paywall {...paywall()} />)
        expect(screen.getByRole('radio', { name: 'Monthly, Popular, 3 days free, $29.99/mo' })).toBeTruthy()
        expect(screen.getByRole('radio', { name: 'Yearly, −19%, $24.17/mo, $289.99/yr' })).toBeTruthy()
    })

    it('waits for the store’s prices without a price or a button to press', async () => {
        await render(<Paywall {...paywall({ offers: null })} />)
        expect(screen.queryByText('$29.99')).toBeNull()
        expect(screen.getByRole('button', { name: 'Subscribe' })).toBeDisabled()
    })

    it('says a failed purchase under the offers', async () => {
        await render(<Paywall {...paywall({ status: 'failed' })} />)
        expect(screen.getByText("The purchase didn't go through. You weren't charged.")).toBeTruthy()
    })

    it('never says nothing was charged once the store took the payment', async () => {
        await render(<Paywall {...paywall({ status: 'unapplied' })} />)
        expect(screen.getByText('Paid, not applied yet. Try Restore in a moment.')).toBeTruthy()
        expect(screen.queryByText(/weren't charged/)).toBeNull()
    })

    it('freezes the offers while the store’s sheet is open', async () => {
        await render(<Paywall {...paywall({ status: 'buying' })} />)
        expect(screen.getByRole('radio', { name: /^Yearly/ })).toBeDisabled()
    })

    it('offers the web’s checkout only to a US storefront', async () => {
        const props = paywall({ webCheckout: true })
        const { rerender } = await render(<Paywall {...props} />)
        await fireEvent.press(screen.getByText('Subscribe on the web'))
        expect(props.onWeb).toHaveBeenCalled()
        await rerender(<Paywall {...paywall({ webCheckout: false })} />)
        expect(screen.queryByText('Subscribe on the web')).toBeNull()
    })

    it('sells no trial once it has ended', async () => {
        await render(<Paywall {...paywall({ context: 'trial-ended' })} />)
        expect(screen.getByText('Your trial has ended')).toBeTruthy()
        expect(screen.queryByText('3 days free')).toBeNull()
        expect(screen.getByText('Renews monthly. Cancel anytime.')).toBeTruthy()
    })

    it('opens the compatible models and closes on the cross', async () => {
        const props = paywall()
        await render(<Paywall {...props} />)
        await fireEvent.press(screen.getByLabelText('See compatible models'))
        expect(props.onModels).toHaveBeenCalled()
        await fireEvent.press(screen.getByLabelText('Close'))
        expect(props.onClose).toHaveBeenCalled()
    })
})

const NO_DATES = { trialEndsAt: null, renewsAt: null, endsAt: null }

describe('the paywall of a workspace already on Pro', () => {
    it('says when a store trial ends, not that it renews', async () => {
        const day = new Date('2027-01-06T10:00:00Z')
        await render(<AlreadyPro interval="monthly" dates={{ trialEndsAt: day, renewsAt: day, endsAt: null }} otherStore={null} onManage={() => {}} onWeb={null} onClose={() => {}} />)
        expect(screen.getByText('Monthly · Trial ends January 6')).toBeTruthy()
        expect(screen.queryByText(/Renews/)).toBeNull()
    })

    it('sends a plan of this store to the store’s own page', async () => {
        const onManage = jest.fn()
        await render(<AlreadyPro interval="monthly" dates={{ trialEndsAt: null, renewsAt: new Date('2027-01-06T10:00:00Z'), endsAt: null }} otherStore={null} onManage={onManage} onWeb={null} onClose={() => {}} />)
        expect(screen.getByText("You're on Rerun Pro")).toBeTruthy()
        await fireEvent.press(screen.getByText('Manage subscription'))
        expect(onManage).toHaveBeenCalled()
    })

    it('only says where a plan paid on the web is managed', async () => {
        await render(<AlreadyPro interval="yearly" dates={NO_DATES} otherStore={null} onManage={null} onWeb={null} onClose={() => {}} />)
        expect(screen.getByText('Subscribed on the web: manage it from your Rerun account.')).toBeTruthy()
        expect(screen.queryByRole('button', { name: 'Manage subscription' })).toBeNull()
    })

    it('names the other store a plan runs on', async () => {
        await render(<AlreadyPro interval="monthly" dates={NO_DATES} otherStore="google" onManage={null} onWeb={null} onClose={() => {}} />)
        expect(screen.getByText('Subscribed through Google Play: manage it there.')).toBeTruthy()
        expect(screen.queryByText(/on the web/)).toBeNull()
    })
})

describe('the plan-less screen that sells', () => {
    it('sells the trial while the workspace has one, the plan once it is spent', async () => {
        const handlers = { onStart: jest.fn(), onRestore: jest.fn(), onTerms: jest.fn(), onPrivacy: jest.fn() }
        const { rerender } = await render(<NoPlanOffer offers={OFFERS} {...handlers} />)
        expect(screen.getByText('3 days free, then $29.99/month.')).toBeTruthy()
        await fireEvent.press(screen.getByText('Start free trial'))
        expect(handlers.onStart).toHaveBeenCalled()
        await rerender(<NoPlanOffer offers={{ ...OFFERS, trialDays: null }} {...handlers} />)
        expect(screen.getByText('$29.99/month. Cancel anytime.')).toBeTruthy()
        expect(screen.getByText('Upgrade')).toBeTruthy()
    })

    it('asks the store again when it gave no price', async () => {
        const handlers = { onStart: jest.fn(), onRestore: jest.fn(), onTerms: jest.fn(), onPrivacy: jest.fn() }
        const unpriced = { onRetry: jest.fn() }
        await render(<NoPlanOffer offers={null} unpriced={unpriced} {...handlers} />)
        expect(screen.getByText("Couldn't load the prices")).toBeTruthy()
        expect(screen.queryByText('Start free trial')).toBeNull()
        await fireEvent.press(screen.getByText('Try again'))
        expect(unpriced.onRetry).toHaveBeenCalled()
        expect(screen.queryByText(/rerun\.build/)).toBeNull()
    })
})

const VIEW: SubscriptionView = { source: 'apple', interval: 'monthly', trialEndsAt: null, renewsAt: new Date('2027-01-06T10:00:00Z'), endsAt: null, credits: 1250, creditTotal: 3000, machine: 'small', storageGb: 0, accounts: { linkedin: 0, whatsapp: 1 } }

describe('the Subscription page', () => {
    const handlers = () => ({ onUpgrade: null, onManage: jest.fn(), onRestore: jest.fn(), onWeb: jest.fn(), onAddCredit: jest.fn(), onAddon: jest.fn() })

    it('manages a plan this phone’s store bills, adds credit and options', async () => {
        const props = handlers()
        await render(<SubscriptionScreen view={VIEW} store="apple" webCheckout={false} {...props} />)
        expect(screen.getByText('Monthly · Renews January 6 · App Store')).toBeTruthy()
        await fireEvent.press(screen.getByText('Manage in the App Store'))
        expect(props.onManage).toHaveBeenCalled()
        expect(screen.getByText('1,250 credits')).toBeTruthy()
        await fireEvent.press(screen.getByText('Add credit'))
        expect(props.onAddCredit).toHaveBeenCalled()
        await fireEvent.press(screen.getByText('WhatsApp Pro'))
        expect(props.onAddon).toHaveBeenCalledWith('whatsapp')
    })

    it('turns the balance orange under a quarter of the credit, red under a tenth, plain when the hub does not say', async () => {
        const props = handlers()
        const { rerender } = await render(<SubscriptionScreen view={VIEW} store="apple" webCheckout={false} {...props} />)
        expect(screen.getByText('1,250 credits')).toHaveStyle({ color: palette.light.foreground })
        await rerender(<SubscriptionScreen view={{ ...VIEW, credits: 600 }} store="apple" webCheckout={false} {...props} />)
        expect(screen.getByText('600 credits')).toHaveStyle({ color: palette.light.warning })
        await rerender(<SubscriptionScreen view={{ ...VIEW, credits: 200 }} store="apple" webCheckout={false} {...props} />)
        expect(screen.getByText('200 credits')).toHaveStyle({ color: palette.light.destructive })
        await rerender(<SubscriptionScreen view={{ ...VIEW, credits: 200, creditTotal: null }} store="apple" webCheckout={false} {...props} />)
        expect(screen.getByText('200 credits')).toHaveStyle({ color: palette.light.foreground })
    })

    it('offers no way to the plan of the web, but its page in the United States', async () => {
        const props = handlers()
        const { rerender } = await render(<SubscriptionScreen view={{ ...VIEW, source: 'stripe' }} store="apple" webCheckout={false} {...props} />)
        expect(screen.queryByText('Manage in the App Store')).toBeNull()
        expect(screen.queryByText('Manage on the web')).toBeNull()
        await rerender(<SubscriptionScreen view={{ ...VIEW, source: 'stripe' }} store="apple" webCheckout {...props} />)
        await fireEvent.press(screen.getByText('Manage on the web'))
        expect(props.onWeb).toHaveBeenCalled()
    })

    it('waits for the hub, then offers the upgrade of a trial', async () => {
        const onUpgrade = jest.fn()
        const { rerender } = await render(<SubscriptionScreen view={null} store="google" webCheckout={false} {...handlers()} />)
        expect(screen.queryByText('Plan')).toBeNull()
        await rerender(<SubscriptionScreen view={{ ...VIEW, source: null, trialEndsAt: new Date('2026-12-23T10:00:00Z') }} store="google" webCheckout={false} {...handlers()} onUpgrade={onUpgrade} />)
        expect(screen.getByText('Trial')).toBeTruthy()
        await fireEvent.press(screen.getByText('Upgrade to Pro'))
        expect(onUpgrade).toHaveBeenCalled()
    })

    it('leaves out the accounts the store does not sell', async () => {
        mockStoreBilling = { ...SELLING, productIds: SELLING.productIds.filter(id => !id.includes('whatsapp')), options: { ...SELLING.options, whatsappSlots: 0 } }
        await render(<SubscriptionSettings />)
        expect(screen.getByText('LinkedIn Pro')).toBeTruthy()
        expect(screen.queryByText('WhatsApp Pro')).toBeNull()
        mockStoreBilling = null
    })

    it('keeps the accounts the workspace holds, sold by the store or not', async () => {
        const productIds = SELLING.productIds.filter(id => !id.includes('whatsapp'))
        mockStoreBilling = { ...SELLING, productIds, options: { ...SELLING.options, whatsappSlots: 1 } }
        await render(<SubscriptionSettings />)
        expect(screen.getByText('LinkedIn Pro')).toBeTruthy()
        expect(screen.getByText('Machine')).toBeTruthy()
        expect(screen.getByText('WhatsApp Pro')).toBeTruthy()
        mockStoreBilling = null
    })
})

describe('the purchase sheet', () => {
    afterEach(() => {
        mockStoreBilling = null
    })

    const sheet = { kind: 'machine' as const, app: undefined, reason: true, status: 'idle' as const, onSelect: jest.fn(), onBuy: jest.fn(), onClose: jest.fn() }

    it('waits for the store, then sells the option chosen', async () => {
        const onBuy = jest.fn()
        const { rerender } = await render(<PurchaseSheet {...sheet} options={null} selectedId={null} onBuy={onBuy} />)
        expect(screen.getByRole('button', { name: 'Buy' })).toBeDisabled()
        await rerender(
            <PurchaseSheet
                {...sheet}
                options={[
                    { id: 'rerun.machine.medium', kind: 'machine', size: 'medium', cpu: 4, ram: 16, price: '$22.99', current: true },
                    { id: 'rerun.machine.large', kind: 'machine', size: 'large', cpu: 8, ram: 32, price: '$79.99' },
                ]}
                selectedId="rerun.machine.large"
                onBuy={onBuy}
            />
        )
        expect(screen.getByText('Your machine is full')).toBeTruthy()
        expect(screen.getByText('Current')).toBeTruthy()
        await fireEvent.press(screen.getByText('Subscribe · $79.99/mo'))
        expect(onBuy).toHaveBeenCalled()
    })

    it('shows what the web already gives beside the store’s levels', async () => {
        await render(<PurchaseSheet {...sheet} kind="storage" options={[{ id: 'rerun.storage.1', kind: 'storage', gb: 50, price: '$11.99' }]} selectedId={null} held="+100 GB on the web" />)
        expect(screen.getByText('+100 GB on the web')).toBeTruthy()
    })

    it('asks the store again when it priced nothing', async () => {
        const onRetry = jest.fn()
        await render(<PurchaseSheet {...sheet} options={[]} selectedId={null} unpriced={{ onRetry }} />)
        await fireEvent.press(screen.getByText('Try again'))
        expect(onRetry).toHaveBeenCalled()
        expect(screen.queryByText('Buy')).toBeNull()
    })

    // RER-1811: without prices to ask for, the sheet used to wait on its placeholders for good.
    it('says to add it on the web when the store does not sell it here', async () => {
        mockStoreBilling = NOT_SOLD
        await render(<StorePurchaseSheet kind="slot" app="linkedin_slot" reason={false} onDone={jest.fn()} onClose={jest.fn()} />)
        expect(screen.getByText('Add it on rerun.build')).toBeTruthy()
        expect(screen.queryByRole('button', { name: 'Buy' })).toBeNull()
    })

    it('buys credit once, and on the web too in the United States', async () => {
        const onWeb = jest.fn()
        await render(<PurchaseSheet {...sheet} kind="credit" options={[{ id: 'rerun.credit.1000', kind: 'credit', credits: 1000, price: '$11.99' }]} selectedId={null} onWeb={onWeb} />)
        expect(screen.getByText('Buy · $11.99')).toBeTruthy()
        await fireEvent.press(screen.getByText('Buy on the web'))
        expect(onWeb).toHaveBeenCalled()
    })
})

describe('the trial line of the Home', () => {
    afterEach(() => {
        mockStoreBilling = null
    })

    it('shows on a trial already taken in a store, whose plan is no longer for sale', async () => {
        mockStoreBilling = { ...SELLING, plan: { ...SELLING.plan, offer: 'none', reason: 'subscribed', billedBy: 'apple', status: 'trialing', trialEndsAt: new Date(Date.now() + 2.5 * 86_400_000).toISOString() } }
        await render(<TrialNotice />)
        expect(screen.getByText('Free trial · 3 days left')).toBeTruthy()
        await fireEvent.press(screen.getByText('Upgrade to Pro'))
        expect(jest.requireMock('expo-router').router.push).toHaveBeenCalledWith({ pathname: '/paywall', params: { context: 'upgrade' } })
    })

    it('stays away once the trial is over, and from a member', async () => {
        mockStoreBilling = { ...SELLING, plan: { ...SELLING.plan, offer: 'none', reason: 'subscribed', billedBy: 'apple', status: 'active', trialEndsAt: null } }
        await render(<TrialNotice />)
        expect(screen.queryByText(/Free trial/)).toBeNull()
        mockStoreBilling = { ...SELLING, accountToken: null, plan: { ...SELLING.plan, status: 'trialing', trialEndsAt: new Date(Date.now() + 86_400_000).toISOString() } }
        await render(<TrialNotice />)
        expect(screen.queryByText(/Free trial/)).toBeNull()
    })

    it('counts the days left, the last one as one', async () => {
        const now = Date.parse('2026-12-20T10:00:00Z')
        expect(trialDaysLeft('2026-12-23T09:00:00Z', now)).toBe(3)
        expect(trialDaysLeft('2026-12-20T11:00:00Z', now)).toBe(1)
        const onPress = jest.fn()
        await render(<TrialNoticeView days={1} onPress={onPress} />)
        expect(screen.getByText('Free trial · 1 day left')).toBeTruthy()
        await fireEvent.press(screen.getByText('Upgrade to Pro'))
        expect(onPress).toHaveBeenCalled()
    })
})

describe('the welcome to Pro', () => {
    const appState = Object.getOwnPropertyDescriptor(AppState, 'currentState')!
    afterEach(() => {
        Object.defineProperty(AppState, 'currentState', appState)
        jest.restoreAllMocks()
    })

    it('throws its confetti once the store’s own confirmation has left the screen', async () => {
        const heard: { listener?: (state: AppStateStatus) => void } = {}
        Object.defineProperty(AppState, 'currentState', { value: 'inactive', configurable: true })
        jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
            heard.listener = handler as (state: AppStateStatus) => void
            return { remove: jest.fn() } as unknown as ReturnType<typeof AppState.addEventListener>
        })
        await render(<ProWelcome onContinue={jest.fn()} />)
        expect(screen.getByText('burst 0')).toBeTruthy()
        await act(async () => heard.listener?.('active'))
        expect(screen.getByText('burst 1')).toBeTruthy()
    })

    it('throws it at once when the app is already in front', async () => {
        Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true })
        await render(<ProWelcome onContinue={jest.fn()} />)
        expect(screen.getByText('burst 1')).toBeTruthy()
    })
})

describe('the compatible models', () => {
    it('reads the first models from the catalogue and counts the rest', () => {
        const { models, more } = modelsLine('claude', 'Rerun')
        expect(models.split(', ')).toHaveLength(3)
        expect(more).toBeGreaterThan(0)
        expect(modelsLine('custom', 'Rerun')).toEqual({ models: '', more: 0 })
    })
})
