import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { Platform } from 'react-native'

import { FilePage } from '@/components/viewer/FilePage'
import { claimSound } from '@/lib/one-sound'

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-webview', () => {
    const { Text: MockText } = jest.requireActual('react-native')
    return { WebView: ({ source }: { source: { uri?: string; html?: string } }) => <MockText testID="web-view">{source.html ?? source.uri}</MockText> }
})
jest.mock('expo-file-system', () => ({
    File: class {
        textSync() {
            return '# Prospects\n<b>Acme</b>'
        }
    },
}))

type MockStatus = { status: string; error?: { message: string } }
let mockPlayerStatus: MockStatus = { status: 'readyToPlay' }
let mockStatusOf: (source: unknown) => MockStatus = () => mockPlayerStatus
let mockPlayerSource: unknown = null
jest.mock('expo-video', () => {
    const { View: MockView } = jest.requireActual('react-native')
    return {
        useVideoPlayer: (source: unknown) => {
            mockPlayerSource = source
            return {
                play: jest.fn(),
                pause: jest.fn(),
                addListener: (_event: string, listener: (payload: MockStatus) => void) => {
                    const timer = setTimeout(() => listener(mockStatusOf(source)))
                    return { remove: () => clearTimeout(timer) }
                },
            }
        },
        VideoView: () => <MockView testID="video-view" />,
    }
})

beforeEach(() => {
    mockPlayerStatus = { status: 'readyToPlay' }
    mockStatusOf = () => mockPlayerStatus
    mockPlayerSource = null
})

const NO_PREVIEW = 'No preview for this file. Share it to open it in another app.'
const DOWNLOAD_FAILED = "Couldn't download this file. Check your connection and try again."
const onAndroid = Platform.OS === 'android'

describe('FilePage', () => {
    it('loads a web page from its local copy', async () => {
        await render(<FilePage url="https://hub/report.html" name="report.html" active nearby load={() => Promise.resolve('file:///cache/report.html')} />)
        expect(await screen.findByText('file:///cache/report.html')).toBeTruthy()
    })

    it('shows a text file as text on Android, where the web view would try to download it', async () => {
        await render(<FilePage url="https://hub/notes.md" name="notes.md" active nearby load={() => Promise.resolve('file:///cache/notes.md')} />)
        const page = await screen.findByTestId('web-view')
        if (onAndroid) expect(page).toHaveTextContent(/<pre[^>]*># Prospects\s&lt;b&gt;Acme&lt;\/b&gt;<\/pre>/)
        else expect(page).toHaveTextContent('file:///cache/notes.md')
    })

    it('plays a video in the player instead of saying it has no preview', async () => {
        await render(<FilePage url="https://hub/clip.mp4" name="clip.mp4" active nearby load={() => Promise.resolve('file:///cache/clip.mp4')} />)
        expect(await screen.findByTestId('video-view')).toBeTruthy()
        expect(screen.queryByText(NO_PREVIEW)).toBeNull()
        expect(screen.queryByTestId('web-view')).toBeNull()
    })

    it('streams a video from its address instead of downloading it whole first', async () => {
        const load = jest.fn(() => new Promise<string>(() => {}))
        const headers = { Authorization: 'Bearer token' }
        await render(<FilePage url="https://hub/api/files/raw?path=cut.mp4" name="cut.mp4" headers={headers} active nearby load={load} />)
        expect(await screen.findByTestId('video-view')).toBeTruthy()
        expect(mockPlayerSource).toEqual({ uri: 'https://hub/api/files/raw?path=cut.mp4', headers })
        expect(load).not.toHaveBeenCalled()
    })

    it('builds the player of a neighbouring video only once it has come on screen', async () => {
        const url = 'https://hub/api/files/raw?path=next.mp4'
        const page = await render(<FilePage url={url} name="next.mp4" active={false} nearby load={() => new Promise<string>(() => {})} />)
        await act(async () => {})
        expect(screen.queryByTestId('video-view')).toBeNull()
        expect(mockPlayerSource).toBeNull()
        await page.rerender(<FilePage url={url} name="next.mp4" active nearby load={() => new Promise<string>(() => {})} />)
        expect(await screen.findByTestId('video-view')).toBeTruthy()
        expect(mockPlayerSource).toEqual({ uri: url, headers: undefined })
        await page.rerender(<FilePage url={url} name="next.mp4" active={false} nearby load={() => new Promise<string>(() => {})} />)
        expect(screen.getByTestId('video-view')).toBeTruthy()
        await page.rerender(<FilePage url={url} name="next.mp4" active={false} nearby={false} load={() => new Promise<string>(() => {})} />)
        await page.rerender(<FilePage url={url} name="next.mp4" active={false} nearby load={() => new Promise<string>(() => {})} />)
        expect(screen.queryByTestId('video-view')).toBeNull()
    })

    it('plays a copy downloaded whole when the stream fails', async () => {
        mockStatusOf = source => (String((source as { uri: string }).uri).startsWith('file:') ? { status: 'readyToPlay' } : { status: 'error', error: { message: 'HTTP 401' } })
        const load = jest.fn(() => Promise.resolve('file:///cache/cut.mp4'))
        await render(<FilePage url="https://hub/api/files/raw?path=cut.mp4" name="cut.mp4" active nearby load={load} />)
        await waitFor(() => expect(mockPlayerSource).toEqual({ uri: 'file:///cache/cut.mp4' }))
        await act(async () => {})
        expect(load).toHaveBeenCalledTimes(1)
        expect(screen.getByTestId('video-view')).toBeTruthy()
        expect(screen.queryByText(NO_PREVIEW)).toBeNull()
    })

    it('downloads nothing for a page far from the screen, and once it comes near', async () => {
        const load = jest.fn(() => Promise.resolve('file:///cache/board.html'))
        const page = await render(<FilePage url="https://hub/board.html" name="board.html" active={false} nearby={false} load={load} />)
        await act(async () => {})
        expect(load).not.toHaveBeenCalled()
        await page.rerender(<FilePage url="https://hub/board.html" name="board.html" active={false} nearby load={load} />)
        await page.rerender(<FilePage url="https://hub/board.html" name="board.html" active nearby load={load} />)
        await act(async () => {})
        expect(load).toHaveBeenCalledTimes(1)
    })

    it('builds no player for a video far from the page on screen', async () => {
        await render(<FilePage url="https://hub/clip.mp4" name="clip.mp4" active={false} nearby={false} load={() => Promise.resolve('file:///cache/clip.mp4')} />)
        await act(async () => {})
        expect(screen.queryByTestId('video-view')).toBeNull()
        expect(screen.queryByText(NO_PREVIEW)).toBeNull()
    })

    it('loads no video into a web view before its page is on screen', async () => {
        await render(<FilePage url="https://hub/clip.webm" name="clip.webm" active={false} nearby load={() => Promise.resolve('file:///cache/clip.webm')} />)
        await act(async () => {})
        expect(screen.queryByTestId('web-view')).toBeNull()
    })

    it('pauses the sound the chat was playing once a video comes on screen', async () => {
        const audioCard = { pause: jest.fn() }
        claimSound(audioCard)
        await render(<FilePage url="https://hub/clip.mp4" name="clip.mp4" active nearby load={() => Promise.resolve('file:///cache/clip.mp4')} />)
        expect(await screen.findByTestId('video-view')).toBeTruthy()
        expect(audioCard.pause).toHaveBeenCalled()
    })

    it('says a video the phone cannot play has no preview, the share sheet stays a tap away', async () => {
        mockPlayerStatus = { status: 'error', error: { message: 'unsupported codec' } }
        await render(<FilePage url="https://hub/clip.mov" name="clip.mov" active nearby load={() => Promise.resolve('file:///cache/clip.mov')} />)
        expect(await screen.findByText(NO_PREVIEW)).toBeTruthy()
        expect(screen.queryByTestId('video-view')).toBeNull()
    })

    it('says a download that failed failed, instead of claiming the file has no preview', async () => {
        mockStatusOf = source => ((source as { uri: string }).uri.startsWith('https') ? { status: 'error', error: { message: 'stream refused' } } : mockPlayerStatus)
        await render(<FilePage url="https://hub/clip.mp4" name="clip.mp4" active nearby load={() => Promise.reject(new Error('timeout'))} />)
        expect(await screen.findByText(DOWNLOAD_FAILED)).toBeTruthy()
        expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy()
        expect(screen.queryByText(NO_PREVIEW)).toBeNull()
    })

    it('downloads the file again from Try again, then shows it', async () => {
        const load = jest.fn().mockRejectedValueOnce(new Error('timeout')).mockResolvedValueOnce('file:///cache/report.html')
        await render(<FilePage url="https://hub/report.html" name="report.html" active nearby load={load} />)
        await fireEvent.press(await screen.findByRole('button', { name: 'Try again' }))
        expect(await screen.findByText('file:///cache/report.html')).toBeTruthy()
        expect(load).toHaveBeenCalledTimes(2)
        expect(screen.queryByText(DOWNLOAD_FAILED)).toBeNull()
    })

    it('sends a PDF to another app on Android instead of a blank page, and reads it in place on iOS', async () => {
        await render(<FilePage url="https://hub/board.pdf" name="Board review Q3.pdf" active nearby load={() => Promise.resolve('file:///cache/board.pdf')} />)
        if (onAndroid) {
            expect(await screen.findByText(NO_PREVIEW)).toBeTruthy()
            expect(screen.queryByTestId('web-view')).toBeNull()
        } else {
            expect(await screen.findByTestId('web-view')).toBeTruthy()
        }
    })
})
