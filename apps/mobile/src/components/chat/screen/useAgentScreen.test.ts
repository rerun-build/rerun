import { act, renderHook } from '@testing-library/react-native'
import type { WebViewMessageEvent } from 'react-native-webview'

import { openDesktop } from '@/api/desktop'

import { useAgentScreen } from './useAgentScreen'

jest.mock('@/api/desktop', () => ({ openDesktop: jest.fn() }))
jest.mock('@/auth/AuthProvider', () => {
    const auth = { session: { access_token: 't' }, me: { workspace: { id: 7 } } }
    return { useAuth: () => auth }
})

const CALLER = { accessToken: 't', workspaceId: 7 }
const said = (type: string, reached?: boolean) => ({ nativeEvent: { data: JSON.stringify({ type, reached }) } }) as WebViewMessageEvent

const watch = async (enabled: boolean) => renderHook((props: { enabled: boolean }) => useAgentScreen('a1', props.enabled), { initialProps: { enabled } })

beforeEach(() => {
    let opened = 0
    jest.mocked(openDesktop)
        .mockReset()
        .mockImplementation(async () => ({ socketUrl: `wss://screen/${++opened}` }) as never)
})

describe('useAgentScreen', () => {
    it('opens a connection as soon as it is enabled, never before', async () => {
        const { result, rerender } = await watch(false)
        expect(openDesktop).not.toHaveBeenCalled()

        await rerender({ enabled: true })
        expect(openDesktop).toHaveBeenCalledTimes(1)
        expect(openDesktop).toHaveBeenCalledWith(CALLER, 'a1', 'watch')
        expect(result.current).toMatchObject({ status: 'loading', uri: expect.stringContaining('screen%2F1') })

        await act(async () => result.current.onMessage(said('connected')))
        expect(result.current.status).toBe('live')
    })

    it('starts over from a new connection when it is enabled again', async () => {
        const { result, rerender } = await watch(true)
        await act(async () => result.current.onMessage(said('connected')))

        await rerender({ enabled: false })
        expect(result.current).toMatchObject({ status: 'loading', uri: null })

        await rerender({ enabled: true })
        expect(openDesktop).toHaveBeenCalledTimes(2)
        expect(result.current).toMatchObject({ status: 'loading', uri: expect.stringContaining('screen%2F2') })
    })

    it('gives up at once on a screen that never came, and reopens one that was lost', async () => {
        const { result } = await watch(true)
        await act(async () => result.current.onMessage(said('disconnected', true)))
        expect(openDesktop).toHaveBeenCalledTimes(2)

        await act(async () => result.current.onMessage(said('disconnected', false)))
        expect(result.current).toMatchObject({ status: 'error', uri: null })
        expect(openDesktop).toHaveBeenCalledTimes(2)
    })

    it('gives up after three dropped sockets, and counts them again once enabled again', async () => {
        const { result, rerender } = await watch(true)
        const drop = () => act(async () => result.current.onMessage(said('disconnected')))
        for (let i = 0; i < 3; i++) await drop()
        expect(openDesktop).toHaveBeenCalledTimes(4)
        await drop()
        expect(result.current).toMatchObject({ status: 'disconnected', uri: null })

        await rerender({ enabled: false })
        await rerender({ enabled: true })
        await drop()
        expect(result.current.status).toBe('loading')
        expect(openDesktop).toHaveBeenCalledTimes(6)
    })
})
