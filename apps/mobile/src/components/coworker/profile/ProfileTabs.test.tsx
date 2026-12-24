import { fireEvent, render, screen } from '@testing-library/react-native'
import { Platform } from 'react-native'

import { ProfileTabs } from './ProfileTabs'

const mockNavigate = jest.fn()

jest.mock('expo-router', () => ({ useNavigation: () => ({ navigate: mockNavigate }), useRoute: () => ({ name: 'routines' }) }))
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }))
jest.mock('@expo/ui/swift-ui', () => {
    const { View } = jest.requireActual('react-native')
    return {
        Host: (props: object) => <View {...props} />,
        Picker: (props: object) => <View testID="picker" {...props} />,
        Image: ({ modifiers }: { modifiers: { label?: string; tag?: string }[] }) => <View testID={`segment-${modifiers.find(modifier => modifier.tag)?.tag}`} accessibilityLabel={modifiers.find(modifier => modifier.label)?.label} />,
        Text: () => null,
    }
})
jest.mock('@expo/ui/swift-ui/modifiers', () => ({ pickerStyle: jest.fn(), tag: (tag: string) => ({ tag }), accessibilityLabel: (label: string) => ({ label }) }))

const NAMES = ['Apps', 'Routines', 'Files', 'Computer', 'Settings']

describe("a coworker card's tabs", () => {
    beforeEach(() => mockNavigate.mockClear())

    // No text shows: each section is an icon, read by its name.
    it('lists the five sections by their names', async () => {
        await render(<ProfileTabs />)
        if (Platform.OS === 'ios') {
            expect(['index', 'routines', 'files', 'computer', 'settings'].map(tag => screen.getByTestId(`segment-${tag}`).props.accessibilityLabel)).toEqual(NAMES)
            expect(screen.getByTestId('picker').props.selection).toBe('routines')
        } else {
            expect(screen.getAllByRole('tab').map(tab => tab.props.accessibilityLabel)).toEqual(NAMES)
            expect(screen.getByRole('tab', { name: 'Routines' })).toBeSelected()
            expect(screen.queryByText('Routines')).toBeNull()
        }
    })

    it('opens another section, and leaves the open one alone', async () => {
        await render(<ProfileTabs />)
        const pick = async (value: string, name: string) => (Platform.OS === 'ios' ? screen.getByTestId('picker').props.onSelectionChange(value) : fireEvent.press(screen.getByRole('tab', { name })))
        await pick('files', 'Files')
        expect(mockNavigate).toHaveBeenCalledWith('files')
        await pick('routines', 'Routines')
        expect(mockNavigate).toHaveBeenCalledTimes(1)
    })
})
