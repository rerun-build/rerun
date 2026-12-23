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

const answer = ['The area is', '', '$$\\int_0^1 x^2\\,dx$$', '', 'and that is it.'].join('\n')

describe('a $$ formula', () => {
    beforeEach(() => {
        lastWebView = null
    })

    it('is drawn by the hub page, handed the source and the theme', async () => {
        await render(<Markdown text={answer} />)
        expect(screen.getByTestId('web-view').props.children).toMatch(/\/math-embed$/)
        expect(lastWebView?.injectedJavaScriptBeforeContentLoaded).toContain(`window.rerunMath = {"source":${JSON.stringify('\\int_0^1 x^2\\,dx')}`)
        expect(lastWebView?.injectedJavaScriptBeforeContentLoaded).toMatch(/"theme":"(light|dark)"/)
        expect(screen.getByText('Formula')).toBeTruthy()
        expect(screen.getByText('and that is it.')).toBeTruthy()
    })

    it('shows its source when KaTeX cannot read it, or when asked', async () => {
        await render(<Markdown text={answer} />)
        await act(() => fireEvent.press(screen.getByLabelText('Source')))
        expect(screen.queryByTestId('web-view')).toBeNull()
        await act(() => fireEvent.press(screen.getByLabelText('Formula')))
        await act(() => lastWebView!.onMessage({ nativeEvent: { data: JSON.stringify({ kind: 'failed' }) } }))
        expect(screen.queryByTestId('web-view')).toBeNull()
        expect(screen.getByText('math')).toBeTruthy()
    })

    it('stays its source while it is still being streamed', async () => {
        await render(<Markdown text={['The area is', '', '$$\\int_0^1 x^2\\,dx$$'].join('\n')} streaming />)
        expect(screen.queryByTestId('web-view')).toBeNull()
        expect(screen.getByText('math')).toBeTruthy()
    })
})

describe('a $…$ formula', () => {
    it('reads inline, in Unicode, and leaves prices alone', async () => {
        await render(<Markdown text={'The energy is $E=mc^2$ and it costs $5 or $10, from \\$3.'} />)
        expect(screen.getByText('E=mc²')).toBeTruthy()
        expect(screen.getByText(/costs \$5 or \$10, from/)).toBeTruthy()
        expect(screen.queryByTestId('web-view')).toBeNull()
    })

    it('keeps a dollar inside code as it is', async () => {
        await render(<Markdown text={'Run `echo $x$` first.'} />)
        expect(screen.getByText(' echo $x$ ')).toBeTruthy()
    })
})
