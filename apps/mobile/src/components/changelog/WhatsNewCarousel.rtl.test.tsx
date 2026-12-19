import { fireEvent, render, screen } from '@testing-library/react-native'
import { Dimensions } from 'react-native'

import { whatsNewEntry } from '@/components/changelog/test-entries'
import { WhatsNewCarousel } from '@/components/changelog/WhatsNewCarousel'

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)

jest.mock('@/components/ui/GlassButton', () => {
    const { Pressable } = jest.requireActual<typeof import('react-native')>('react-native')
    return { GLASS_BUTTON_SIZE: 44, GlassButton: ({ label, onPress }: { label: string; onPress: () => void }) => <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} /> }
})

// The reading direction is read once, when its module loads: this file loads it as an Arabic or Hebrew app does.
jest.mock('@/lib/reading-direction', () => {
    const { I18nManager } = jest.requireActual<typeof import('react-native')>('react-native')
    jest.replaceProperty(I18nManager, 'isRTL', true)
    return jest.requireActual('@/lib/reading-direction')
})

const entries = [whatsNewEntry('rail'), whatsNewEntry('vault')]

const scrolledTo = (x: number, width: number) => ({ nativeEvent: { contentOffset: { x, y: 0 }, contentSize: { width: width * entries.length, height: 0 }, layoutMeasurement: { width, height: 0 } } })

describe('WhatsNewCarousel in a right-to-left app', () => {
    it('counts the pages from the right: the first announcement is the rightmost', async () => {
        await render(<WhatsNewCarousel entries={entries} onDone={jest.fn()} />)
        const width = Dimensions.get('window').width
        const pages = screen.getByTestId('whats-new-pages')
        await fireEvent(pages, 'momentumScrollEnd', scrolledTo(width, width))
        expect(screen.getByText('Skip')).toBeTruthy()
        await fireEvent(pages, 'momentumScrollEnd', scrolledTo(0, width))
        expect(screen.queryByText('Skip')).toBeNull()
        expect(screen.getByLabelText('Done')).toBeTruthy()
    })
})
