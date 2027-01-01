import mobileCards from '@rerun/i18n/messages/en/mobileCards.json'
import mobileChat from '@rerun/i18n/messages/en/mobileChat.json'
import { act, render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { IntlProvider } from 'use-intl'

import { FileCardView } from '@/components/chat/cards/FileCardView'
import { UserBubble } from '@/components/chat/Messages'
import { loadVideoPoster } from '@/lib/video-poster'

jest.mock('@/config/environment', () => ({ environment: { apiUrl: 'https://hub.test' } }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 'jwt' }, me: { workspace: { id: 7 } } }) }))
jest.mock('@/lib/video-poster', () => ({ loadVideoPoster: jest.fn() }))
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null, Circle: () => null, Rect: () => null, G: () => null }))
jest.mock('expo-image', () => {
    const { Text: Label } = jest.requireActual('react-native')
    return { Image: () => <Label>poster</Label> }
})

const poster = jest.mocked(loadVideoPoster)
const show = (node: ReactNode) =>
    render(
        <IntlProvider locale="en" messages={{ mobileChat, mobileCards } as never}>
            <GestureHandlerRootView>{node}</GestureHandlerRootView>
        </IntlProvider>
    )

const entry = (name: string) => ({ path: `out/${name}`, name, size: 1_000, scope: 'agent' as const })

beforeEach(() => poster.mockReset())
afterEach(() => jest.useRealTimers())

describe('a video in the chat', () => {
    it('shows its first frame in the card of a coworker, read through the hub', async () => {
        poster.mockResolvedValue({ width: 240, height: 135 } as never)
        await show(<FileCardView agentId="a1" card={{ kind: 'file', files: [entry('clip.mp4'), entry('brief.pdf')] }} />)
        expect(await screen.findByText('poster')).toBeTruthy()
        expect(poster).toHaveBeenCalledTimes(1)
        expect(poster).toHaveBeenCalledWith('https://hub.test/api/files/raw?agentId=a1&path=out%2Fclip.mp4', expect.objectContaining({ Authorization: 'Bearer jwt' }))
    })

    it('shows it on a video the person sent, and nothing but its name when the phone cannot read it', async () => {
        poster.mockResolvedValueOnce({ width: 240, height: 135 } as never)
        await show(<UserBubble text="" media={[{ url: 'https://hub.test/api/files/raw?agentId=a1&path=a.mov', name: 'a.mov' }]} />)
        expect(await screen.findByText('poster')).toBeTruthy()
        poster.mockResolvedValueOnce(null)
        await show(<UserBubble text="" media={[{ url: 'https://hub.test/api/files/raw?agentId=a1&path=b.webm', name: 'b.webm' }]} />)
        expect(screen.getByText('b.webm')).toBeTruthy()
        expect(screen.queryByText('poster')).toBeNull()
    })

    it('reads it once more after a failure, and never a third time', async () => {
        jest.useFakeTimers()
        const later = () => act(() => jest.advanceTimersByTimeAsync(10_000))
        const sent = (name: string) => <UserBubble text="" media={[{ url: `https://hub.test/api/files/raw?agentId=a1&path=${name}`, name }]} />

        poster.mockResolvedValueOnce(null).mockResolvedValueOnce({ width: 240, height: 135 } as never)
        const slow = await show(sent('slow.mp4'))
        expect(screen.queryByText('poster')).toBeNull()
        await later()
        expect(screen.getByText('poster')).toBeTruthy()
        await slow.unmount()

        poster.mockReset().mockResolvedValue(null)
        await show(sent('c.webm'))
        await later()
        await later()
        expect(poster).toHaveBeenCalledTimes(2)
    })

    it('does not read again for a message that is gone', async () => {
        jest.useFakeTimers()
        poster.mockResolvedValue(null)
        const view = await show(<UserBubble text="" media={[{ url: 'https://hub.test/api/files/raw?agentId=a1&path=d.mp4', name: 'd.mp4' }]} />)
        await view.unmount()
        await act(() => jest.advanceTimersByTimeAsync(10_000))
        expect(poster).toHaveBeenCalledTimes(1)
    })
})
