import { render, screen } from '@testing-library/react-native'

import WhatsNewSheet from '@/app/whats-new'
import { whatsNewEntry } from '@/components/changelog/test-entries'

const mockMarkRead = jest.fn()
const mockUnread = [whatsNewEntry('rail'), whatsNewEntry('vault')]
const mockRead = whatsNewEntry('voice')
const mockParams: { all?: string } = {}

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true }, useLocalSearchParams: () => mockParams }))
jest.mock('@/data/useWhatsNew', () => ({ useWhatsNew: () => ({ entries: [mockRead, ...mockUnread], unread: mockUnread, markRead: mockMarkRead }) }))

describe('the What’s new sheet', () => {
    it('marks what it showed read when it closes, however it closes', async () => {
        const { unmount } = await render(<WhatsNewSheet />)
        expect(screen.getByText('Title rail')).toBeTruthy()
        expect(mockMarkRead).not.toHaveBeenCalled()
        await unmount()
        expect(mockMarkRead).toHaveBeenCalledWith(mockUnread)
    })

    it('shows the announcements read already when a message points at them', async () => {
        mockParams.all = '1'
        await render(<WhatsNewSheet />)
        expect(screen.getByText('Title voice')).toBeTruthy()
        delete mockParams.all
    })
})
