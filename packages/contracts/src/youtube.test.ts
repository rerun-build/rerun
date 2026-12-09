import { describe, expect, it } from 'vitest'
import { youtubeEmbedUrl, youtubeThumbnailUrls, youtubeVideoId } from './youtube.js'

describe('youtubeVideoId', () => {
    it.each([
        ['https://www.youtube.com/watch?v=4xhNC4LXwNw', '4xhNC4LXwNw'],
        ['https://youtube.com/watch?v=4xhNC4LXwNw&t=12s', '4xhNC4LXwNw'],
        ['https://youtu.be/QjsCTyKBfSk', 'QjsCTyKBfSk'],
        ['https://www.youtube.com/embed/QjsCTyKBfSk', 'QjsCTyKBfSk'],
        ['https://www.youtube.com/shorts/QjsCTyKBfSk', 'QjsCTyKBfSk'],
    ])('reads the id of %s', (url, id) => {
        expect(youtubeVideoId(url)).toBe(id)
    })

    it('finds nothing outside YouTube', () => {
        expect(youtubeVideoId('https://vimeo.com/12345')).toBeNull()
        expect(youtubeEmbedUrl('https://vimeo.com/12345')).toBeNull()
        expect(youtubeThumbnailUrls('https://vimeo.com/12345')).toBeNull()
    })
})

describe('youtubeEmbedUrl', () => {
    it('embeds without cookies and starts on demand', () => {
        expect(youtubeEmbedUrl('https://youtu.be/QjsCTyKBfSk')).toBe('https://www.youtube-nocookie.com/embed/QjsCTyKBfSk?rel=0')
        expect(youtubeEmbedUrl('https://youtu.be/QjsCTyKBfSk', { autoplay: true })).toBe('https://www.youtube-nocookie.com/embed/QjsCTyKBfSk?rel=0&autoplay=1')
    })
})

describe('youtubeThumbnailUrls', () => {
    it('falls back from the sharp picture to the one every video has', () => {
        expect(youtubeThumbnailUrls('https://youtu.be/QjsCTyKBfSk')).toEqual({
            sharp: 'https://i.ytimg.com/vi/QjsCTyKBfSk/maxresdefault.jpg',
            fallback: 'https://i.ytimg.com/vi/QjsCTyKBfSk/mqdefault.jpg',
        })
    })
})
