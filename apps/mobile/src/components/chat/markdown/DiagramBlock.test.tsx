import { act, fireEvent, render, screen } from '@testing-library/react-native'

import { Markdown } from '@/components/chat/Markdown'

type WebViewProps = { source: { uri: string }; injectedJavaScriptBeforeContentLoaded: string; onMessage: (event: { nativeEvent: { data: string } }) => void; onError: () => void }

let lastWebView: WebViewProps | null = null

jest.mock('@/auth/AuthProvider', () => {
    const auth = { session: { access_token: 't' }, me: { user: { id: 'u1' }, workspace: { id: 7 } } }
    return { useAuth: () => auth }
})

jest.mock('react-native-webview', () => {
    const { Text: MockText } = jest.requireActual('react-native')
    return {
        WebView: (props: WebViewProps) => {
            lastWebView = props
            return <MockText testID="web-view">{props.source.uri}</MockText>
        },
    }
})

const page = ['Before.', '', '```mermaid', 'flowchart LR', '    A --> B', '```'].join('\n')

describe('a mermaid block', () => {
    beforeEach(() => {
        lastWebView = null
    })

    it('is drawn by the hub page, handed the source and the theme', async () => {
        await render(<Markdown text={page} />)
        expect(screen.getByTestId('web-view').props.children).toMatch(/\/diagram-embed$/)
        expect(lastWebView?.injectedJavaScriptBeforeContentLoaded).toContain(JSON.stringify('flowchart LR\n    A --> B'))
        expect(lastWebView?.injectedJavaScriptBeforeContentLoaded).toMatch(/"theme":"(light|dark)"/)
        expect(screen.getByText('Diagram')).toBeTruthy()
    })

    it('shows its code when the hub cannot draw it, or when asked', async () => {
        await render(<Markdown text={page} />)
        await act(() => lastWebView!.onMessage({ nativeEvent: { data: JSON.stringify({ kind: 'failed' }) } }))
        expect(screen.queryByTestId('web-view')).toBeNull()
        expect(screen.getByText('mermaid')).toBeTruthy()
    })

    it('shows its code when the hub never answers', async () => {
        jest.useFakeTimers()
        try {
            await render(<Markdown text={page} />)
            await act(() => jest.advanceTimersByTime(15_000))
            expect(screen.queryByTestId('web-view')).toBeNull()
            expect(screen.getByText('mermaid')).toBeTruthy()
        } finally {
            jest.useRealTimers()
        }
    })

    it('keeps the drawing once the hub told its height', async () => {
        jest.useFakeTimers()
        try {
            await render(<Markdown text={page} />)
            await act(() => lastWebView!.onMessage({ nativeEvent: { data: JSON.stringify({ kind: 'drawn', height: 240 }) } }))
            await act(() => jest.advanceTimersByTime(30_000))
            expect(screen.getByTestId('web-view')).toBeTruthy()
        } finally {
            jest.useRealTimers()
        }
    })

    it('switches to its source and back', async () => {
        await render(<Markdown text={page} />)
        await act(() => fireEvent.press(screen.getByLabelText('Source')))
        expect(screen.queryByTestId('web-view')).toBeNull()
        await act(() => fireEvent.press(screen.getByLabelText('Diagram')))
        expect(screen.getByTestId('web-view')).toBeTruthy()
    })

    it('stays code while it is still being streamed', async () => {
        await render(<Markdown text={page} streaming />)
        expect(screen.queryByTestId('web-view')).toBeNull()
    })
})
