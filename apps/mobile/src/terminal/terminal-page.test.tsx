import mobileChat from '@rerun/i18n/messages/en/mobileChat.json'
import mobileCommon from '@rerun/i18n/messages/en/mobileCommon.json'
import { act, render, screen } from '@testing-library/react-native'
import { IntlProvider } from 'use-intl'

import { ApiError } from '@/api/client'
import { TerminalPage } from '@/app/terminal'

type WebViewProps = { source: { uri: string }; injectedJavaScriptBeforeContentLoaded: string; onMessage: (event: { nativeEvent: { data: string } }) => void; onHttpError: () => void }

let lastWebView: WebViewProps | null = null
const mockInject = jest.fn()
const mockHub = jest.fn()
const mockCaller = { accessToken: 't', workspaceId: 7 }
jest.mock('@/auth/useCaller', () => ({ useCaller: () => mockCaller }))
jest.mock('@/api/client', () => ({ ...jest.requireActual('@/api/client'), hub: (...args: unknown[]) => mockHub(...args) }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-webview', () => {
    const { useImperativeHandle } = jest.requireActual('react')
    return {
        WebView: ({ ref, ...props }: WebViewProps & { ref: React.Ref<unknown> }) => {
            useImperativeHandle(ref, () => ({ injectJavaScript: mockInject }))
            lastWebView = props
            return null
        },
    }
})

const asks = (id: number) => act(async () => lastWebView!.onMessage({ nativeEvent: { data: JSON.stringify({ kind: 'connect', id }) } }))

describe('the terminal screen', () => {
    beforeEach(async () => {
        jest.clearAllMocks()
        await render(
            <IntlProvider locale="en" messages={{ mobileChat, mobileCommon } as never} onError={() => {}} getMessageFallback={({ key }) => key}>
                <TerminalPage target={{ kind: 'machine' }} title="Workspace machine" />
            </IntlProvider>,
        )
    })

    it('hands the page what to draw, and a socket of its own for each opening', async () => {
        expect(lastWebView?.source.uri).toMatch(/\/terminal-view\?theme=(light|dark)$/)
        expect(lastWebView?.injectedJavaScriptBeforeContentLoaded).toContain('"kind":"shell","title":"Workspace machine"')
        mockHub.mockResolvedValueOnce({ socketUrl: 'wss://host.test/one' })
        await asks(1)
        expect(mockHub).toHaveBeenCalledWith(expect.anything(), { ...mockCaller, body: { kind: 'machine' } })
        expect(mockInject.mock.calls.at(-1)[0]).toContain('{"id":1,"socketUrl":"wss://host.test/one"}')
    })

    it('tells the page a refusal that lasts from one that may pass', async () => {
        mockHub.mockRejectedValueOnce(new ApiError(403, 'Not allowed'))
        await asks(1)
        expect(mockInject.mock.calls.at(-1)[0]).toContain('{"id":1,"error":"Not allowed","denied":true}')
        mockHub.mockRejectedValueOnce(new ApiError(503, 'Unreachable'))
        await asks(2)
        expect(mockInject.mock.calls.at(-1)[0]).toContain('{"id":2,"error":"Unreachable","denied":false}')
    })

    it('says it could not open on a hub that has no such page', async () => {
        await act(async () => lastWebView!.onHttpError())
        expect(screen.getByText('The terminal could not open')).toBeTruthy()
    })
})
