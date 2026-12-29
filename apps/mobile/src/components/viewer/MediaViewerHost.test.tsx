import { act, render } from '@testing-library/react-native'

import { MediaViewerHost } from '@/components/viewer/MediaViewerHost'
import { closeViewer, openViewer } from '@/components/viewer/viewer-store'

const mockPages: { url: string; active: boolean; nearby: boolean }[] = []
jest.mock('@/components/viewer/FilePage', () => ({
    FilePage: ({ url, active, nearby }: { url: string; active: boolean; nearby: boolean }) => {
        mockPages.push({ url, active, nearby })
        return null
    },
}))
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }) }))
jest.mock('@/auth/useCaller', () => ({ useCaller: () => null }))
jest.mock('@/components/ui/GlassButton', () => ({ GlassButton: () => null }))

afterEach(async () => {
    await act(async () => closeViewer())
    mockPages.length = 0
})

describe('MediaViewerHost', () => {
    it('never renders the first page as the one on screen when opened on another', async () => {
        await render(<MediaViewerHost />)
        await act(async () => openViewer([{ url: 'https://hub/big.mp4', name: 'big.mp4' }, { url: 'https://hub/mid.mp4', name: 'mid.mp4' }], 1))
        expect(mockPages.filter(page => page.url === 'https://hub/big.mp4' && page.active)).toEqual([])
        expect(mockPages.at(-1)).toEqual({ url: 'https://hub/mid.mp4', active: true, nearby: true })
    })
})
