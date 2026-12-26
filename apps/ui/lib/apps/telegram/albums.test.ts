import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ALBUM_WINDOW_MS, gatherAlbum } from './albums'
import type { TelegramMessage } from './events'

const photo = (messageId: number): TelegramMessage => ({ message_id: messageId, media_group_id: 'g1', chat: { id: 42, type: 'private' }, date: 1765000000, photo: [{ file_id: `p${messageId}`, file_unique_id: `u${messageId}`, width: 1, height: 1 }] })

beforeEach(() => {
    vi.useFakeTimers()
})

afterEach(() => {
    vi.useRealTimers()
})

describe('gatherAlbum', () => {
    it('hands the whole album, in order, to the item that came first, and nothing to the others', async () => {
        const first = gatherAlbum('c1:g1', photo(12))
        const second = gatherAlbum('c1:g1', photo(11))
        const third = gatherAlbum('c1:g1', photo(13))
        await vi.advanceTimersByTimeAsync(ALBUM_WINDOW_MS)
        expect(await second).toBeNull()
        expect(await third).toBeNull()
        expect((await first)?.map(item => item.message_id)).toEqual([11, 12, 13])
    })

    it('starts a new album once the window is over', async () => {
        const first = gatherAlbum('c1:g1', photo(1))
        await vi.advanceTimersByTimeAsync(ALBUM_WINDOW_MS)
        await first
        const next = gatherAlbum('c1:g1', photo(2))
        await vi.advanceTimersByTimeAsync(ALBUM_WINDOW_MS)
        expect((await next)?.map(item => item.message_id)).toEqual([2])
    })

    it('keeps two albums apart', async () => {
        const one = gatherAlbum('c1:g1', photo(1))
        const other = gatherAlbum('c1:g2', photo(2))
        await vi.advanceTimersByTimeAsync(ALBUM_WINDOW_MS)
        expect((await one)?.map(item => item.message_id)).toEqual([1])
        expect((await other)?.map(item => item.message_id)).toEqual([2])
    })
})
