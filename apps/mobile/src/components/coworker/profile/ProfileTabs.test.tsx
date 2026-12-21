import { fireEvent, render, screen } from '@testing-library/react-native'

import { ProfileTabs } from './ProfileTabs'

const mockNavigate = jest.fn()

jest.mock('expo-router', () => ({ useNavigation: () => ({ navigate: mockNavigate }), useRoute: () => ({ name: 'routines' }) }))
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }))

describe("a coworker card's tabs", () => {
    beforeEach(() => mockNavigate.mockClear())

    it('lists the five sections and marks the open one', async () => {
        await render(<ProfileTabs />)
        expect(screen.getAllByRole('tab').map(tab => tab.props.accessibilityLabel)).toEqual(['Apps', 'Routines', 'Files', 'Computer', 'Settings'])
        expect(screen.getByRole('tab', { name: 'Routines' }).props.accessibilityState).toEqual({ selected: true })
        expect(screen.getByRole('tab', { name: 'Apps' }).props.accessibilityState).toEqual({ selected: false })
    })

    it('opens another section, and leaves the open one alone', async () => {
        await render(<ProfileTabs />)
        await fireEvent.press(screen.getByRole('tab', { name: 'Files' }))
        expect(mockNavigate).toHaveBeenCalledWith('files')
        await fireEvent.press(screen.getByRole('tab', { name: 'Routines' }))
        expect(mockNavigate).toHaveBeenCalledTimes(1)
    })
})
