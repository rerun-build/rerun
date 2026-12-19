import { render } from '@testing-library/react-native'
import { router } from 'expo-router'

import { whatsNewEntry } from '@/components/changelog/test-entries'
import { WhatsNewWatch } from '@/components/changelog/WhatsNewWatch'

const mockState = { unread: [whatsNewEntry('rail')], pathname: '/' }

jest.mock('expo-router', () => ({ router: { push: jest.fn() }, usePathname: () => mockState.pathname }))
jest.mock('@/data/useWhatsNew', () => ({ useWhatsNew: () => ({ unread: mockState.unread, markRead: jest.fn() }) }))

describe('WhatsNewWatch', () => {
    beforeEach(() => {
        jest.mocked(router.push).mockClear()
        mockState.unread = [whatsNewEntry('rail')]
        mockState.pathname = '/'
    })

    it('opens the sheet once per launch when something is unread on the Home', async () => {
        const { rerender } = await render(<WhatsNewWatch />)
        expect(router.push).toHaveBeenCalledWith('/whats-new')
        mockState.unread = [whatsNewEntry('rail'), whatsNewEntry('vault')]
        await rerender(<WhatsNewWatch />)
        expect(router.push).toHaveBeenCalledTimes(1)
    })

    it('waits for the Home or a chat: never on top of a screen the person opened', async () => {
        mockState.pathname = '/settings'
        const { rerender } = await render(<WhatsNewWatch />)
        expect(router.push).not.toHaveBeenCalled()
        mockState.pathname = '/'
        await rerender(<WhatsNewWatch />)
        expect(router.push).toHaveBeenCalledTimes(1)
    })

    it('opens nothing when everything was read', async () => {
        mockState.unread = []
        await render(<WhatsNewWatch />)
        expect(router.push).not.toHaveBeenCalled()
    })
})
