import { fireEvent, render, screen } from '@testing-library/react-native'

import { NoPlan } from './NoPlan'

let mockOffer: 'trial' | 'buy' | 'none' = 'trial'
jest.mock('@/store/useStorePurchase', () => {
    const { SELLING } = jest.requireActual('@/store/__fixtures__/store-billing')
    return { useStorePurchase: () => ({ billing: { ...SELLING, plan: { ...SELLING.plan, offer: mockOffer } }, sellable: true, restore: jest.fn() }) }
})
jest.mock('@/components/billing/NoPlanOffer', () => {
    const { Pressable, Text } = jest.requireActual('react-native')
    return { NoPlanOffer: ({ onStart }: { onStart: () => void }) => <Pressable onPress={onStart}><Text>offer</Text></Pressable> }
})
// The paywall as NoPlan drives it: open or not, a purchase, then Continue on the welcome.
jest.mock('@/components/billing/PaywallScreen', () => {
    const { Pressable, Text, View } = jest.requireActual('react-native')
    return {
        usePlanOffers: () => ({ offers: null, unpriced: null }),
        useLegalLinks: () => ({ onTerms: jest.fn(), onPrivacy: jest.fn() }),
        PaywallModal: ({ open, onPurchased, onDone }: { open: boolean; onPurchased: () => void; onDone: () => void }) =>
            open ? (
                <View>
                    <Pressable onPress={onPurchased}><Text>buy</Text></Pressable>
                    <Pressable onPress={onDone}><Text>continue</Text></Pressable>
                </View>
            ) : null,
    }
})
jest.mock('@/components/home/AccountMenu', () => ({ AccountMenu: () => null }))
jest.mock('@/components/home/WorkspaceMenu', () => ({ WorkspaceMenu: () => null }))
jest.mock('@/components/orb/ForemanOrb', () => ({ ForemanOrb: () => null }))
jest.mock('@/components/layout/PaneSize', () => ({ usePaneInsets: () => ({ left: 0, right: 0 }) }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)

describe('the plan-less screen', () => {
    beforeEach(() => {
        mockOffer = 'trial'
    })

    it('keeps the welcome up once the plan is bought, though the hub has nothing left to sell', async () => {
        const view = await render(<NoPlan />)
        await fireEvent.press(screen.getByText('offer'))
        await fireEvent.press(screen.getByText('buy'))
        mockOffer = 'none'
        await view.rerender(<NoPlan />)
        expect(screen.getByText('continue')).toBeTruthy()
        await fireEvent.press(screen.getByText('continue'))
        expect(screen.queryByText('continue')).toBeNull()
    })

    it('says there is no plan where nothing is for sale', async () => {
        mockOffer = 'none'
        await render(<NoPlan />)
        expect(screen.queryByText('offer')).toBeNull()
        expect(screen.queryByText('buy')).toBeNull()
    })
})
