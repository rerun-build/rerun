import { render, screen } from '@testing-library/react-native'
import { Platform } from 'react-native'

import { SegmentedControl } from '@/components/ui/SegmentedControl'

jest.mock('@expo/ui/swift-ui', () => {
    const { Text, View } = jest.requireActual('react-native')
    return {
        Host: (props: object) => <View testID="host" {...props} />,
        Picker: (props: object) => <View testID="picker" {...props} />,
        Text: (props: object) => <Text {...props} />,
    }
})
jest.mock('@expo/ui/swift-ui/modifiers', () => ({ pickerStyle: jest.fn(), tag: jest.fn() }))

const mockSelection = jest.fn()
jest.mock('@/lib/haptics', () => ({ selectionAsync: () => mockSelection() }))

const describeOnIos = Platform.OS === 'ios' ? describe : describe.skip

const OPTIONS = [
    { value: 'available', label: 'Available' },
    { value: 'connected', label: 'Connected' },
] as const

describeOnIos('SegmentedControl on iOS', () => {
    beforeEach(() => mockSelection.mockClear())

    // Inside a page that scrolls, a Host that keeps the window's safe area can stay pushed down by the
    // status bar's inset after a fast scroll, drawn under the content that follows and out of reach (RER-1672).
    it('ignores the safe area of the window', async () => {
        await render(<SegmentedControl options={OPTIONS} value="available" onChange={jest.fn()} />)
        expect(screen.getByTestId('host').props.ignoreSafeArea).toBe('all')
    })

    it('hands the chosen value back', async () => {
        const onChange = jest.fn()
        await render(<SegmentedControl options={OPTIONS} value="available" onChange={onChange} />)
        screen.getByTestId('picker').props.onSelectionChange('connected')
        expect(onChange).toHaveBeenCalledWith('connected')
        expect(mockSelection).toHaveBeenCalledTimes(1)
    })

    it('stays still when the picker reports the value it already has', async () => {
        await render(<SegmentedControl options={OPTIONS} value="available" onChange={jest.fn()} />)
        screen.getByTestId('picker').props.onSelectionChange('available')
        expect(mockSelection).not.toHaveBeenCalled()
    })
})
