import { createVideoPlayer } from 'expo-video'

import { loadVideoPoster } from './video-poster'

type FakePlayer = { loaded: () => void; refused: () => void; release: jest.Mock; replaceAsync: jest.Mock; generateThumbnailsAsync: jest.Mock }

const FRAME = { width: 240, height: 135 }

const mockPlayers: FakePlayer[] = []
jest.mock('expo-video', () => ({
    createVideoPlayer: jest.fn(() => {
        const player: FakePlayer = {
            loaded: () => {},
            refused: () => {},
            release: jest.fn(),
            replaceAsync: jest.fn(
                () =>
                    new Promise<void>((resolve, reject) => {
                        player.loaded = resolve
                        player.refused = () => reject(new Error('Cannot Open'))
                    })
            ),
            generateThumbnailsAsync: jest.fn(async () => [{ width: 240, height: 135 }]),
        }
        mockPlayers.push(player)
        return player
    }),
}))

const flush = () => new Promise<void>(resolve => setImmediate(() => resolve()))

beforeEach(() => {
    mockPlayers.length = 0
    jest.mocked(createVideoPlayer).mockClear()
})

describe('loadVideoPoster', () => {
    it('reads the first frame with the headers of the person, once per video, and lets the player go', async () => {
        const reading = loadVideoPoster('https://hub/a.mp4', { Authorization: 'Bearer jwt' })
        await flush()
        expect(mockPlayers[0].replaceAsync).toHaveBeenCalledWith({ uri: 'https://hub/a.mp4', headers: { Authorization: 'Bearer jwt' } })
        expect(mockPlayers[0].generateThumbnailsAsync).not.toHaveBeenCalled()
        mockPlayers[0].loaded()
        expect(await reading).toEqual(FRAME)
        expect(mockPlayers[0].release).toHaveBeenCalledTimes(1)
        await loadVideoPoster('https://hub/a.mp4')
        expect(createVideoPlayer).toHaveBeenCalledTimes(1)
    })

    it('asks again when the player has not taken the video yet', async () => {
        const reading = loadVideoPoster('https://hub/late.mp4')
        await flush()
        mockPlayers[0].generateThumbnailsAsync.mockResolvedValueOnce([])
        mockPlayers[0].loaded()
        expect(await reading).toEqual(FRAME)
        expect(mockPlayers[0].generateThumbnailsAsync).toHaveBeenCalledTimes(2)
    })

    it('reads one video at a time', async () => {
        const first = loadVideoPoster('https://hub/1.mp4')
        const second = loadVideoPoster('https://hub/2.mp4')
        await flush()
        expect(mockPlayers).toHaveLength(1)
        mockPlayers[0].loaded()
        await first
        await flush()
        expect(mockPlayers).toHaveLength(2)
        mockPlayers[1].loaded()
        expect(await second).not.toBeNull()
    })

    it('gives nothing for a video the phone cannot read, frees the player and may try again', async () => {
        const reading = loadVideoPoster('https://hub/b.webm')
        await flush()
        mockPlayers[0].refused()
        expect(await reading).toBeNull()
        expect(mockPlayers[0].release).toHaveBeenCalledTimes(1)
        const again = loadVideoPoster('https://hub/b.webm')
        await flush()
        expect(mockPlayers).toHaveLength(2)
        mockPlayers[1].loaded()
        expect(await again).not.toBeNull()
    })
})
