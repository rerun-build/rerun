import { MAX_UPLOAD_FILE_BYTES } from '@rerun/contracts'

import { ApiError } from '@/api/client'

import { attachFailureMessage, fitAttachments, galleryAttachment, imageAttachment, isImage, libraryAttachment, MAX_ATTACHMENTS, patchAttachment, type ComposerAttachment } from './attachments'

const file = (name: string, size?: number): ComposerAttachment => ({ uri: `file:///${name}`, name, mimeType: 'application/pdf', size })

describe('fitAttachments', () => {
    it('keeps no more than the limit and names what did not fit', () => {
        const added = Array.from({ length: MAX_ATTACHMENTS + 2 }, (_, index) => file(`f${index}.pdf`))
        const { attachments, noRoom } = fitAttachments([file('kept.pdf')], added)
        expect(attachments).toHaveLength(MAX_ATTACHMENTS)
        expect(noRoom).toEqual(added.slice(MAX_ATTACHMENTS - 1))
    })

    it('sets aside a file over the upload limit', () => {
        const big = file('big.mov', MAX_UPLOAD_FILE_BYTES + 1)
        expect(fitAttachments([], [big, file('ok.pdf', 10)])).toEqual({ attachments: [file('ok.pdf', 10)], tooBig: [big], noRoom: [] })
    })

    it('does not add the same file twice', () => {
        expect(fitAttachments([file('a.pdf')], [file('a.pdf')]).attachments).toHaveLength(1)
    })
})

describe('imageAttachment', () => {
    it('is named after its file, a JPEG', () => {
        const photo = imageAttachment('file:///tmp/IMG_1.jpg', 0)
        expect(photo).toEqual({ uri: 'file:///tmp/IMG_1.jpg', name: 'IMG_1.jpg', mimeType: 'image/jpeg' })
        expect(isImage(photo)).toBe(true)
        expect(isImage(file('a.pdf'))).toBe(false)
    })
})

describe('libraryAttachment', () => {
    it('keeps a video of the gallery a video, under its own name and size', () => {
        expect(libraryAttachment({ uri: 'file:///cache/3f2a.mp4', type: 'video', mimeType: 'video/quicktime', fileName: 'IMG_0042.MOV', fileSize: 9_000_000 }, 0)).toEqual({ uri: 'file:///cache/3f2a.mp4', name: 'IMG_0042.MOV', mimeType: 'video/quicktime', size: 9_000_000 })
    })

    it('names a video the gallery gave no name or type after its file, an MP4', () => {
        expect(libraryAttachment({ uri: 'file:///cache/3f2a.mp4', type: 'video' }, 1)).toEqual({ uri: 'file:///cache/3f2a.mp4', name: '3f2a.mp4', mimeType: 'video/mp4', size: undefined })
    })

    it('keeps a photo a JPEG named after its file, with its size', () => {
        expect(libraryAttachment({ uri: 'file:///tmp/IMG_1.jpg', type: 'image', fileName: 'IMG_1.HEIC', fileSize: 1200 }, 0)).toEqual({ uri: 'file:///tmp/IMG_1.jpg', name: 'IMG_1.jpg', mimeType: 'image/jpeg', size: 1200 })
    })
})

describe('patchAttachment', () => {
    const photo = galleryAttachment({ id: 'photo-1', video: false })

    it('changes the file it names, a photo of the gallery by its identifier while it has no file yet', () => {
        expect(patchAttachment([file('a.pdf'), photo], 'photo-1', { uri: 'file:///1.jpg' })).toEqual([file('a.pdf'), { ...photo, uri: 'file:///1.jpg' }])
        expect(patchAttachment([file('a.pdf'), photo], 'file:///a.pdf', null)).toEqual([photo])
    })

    it('leaves the list as it is when the file is gone, so nothing draws again', () => {
        const list = [photo]
        expect(patchAttachment(list, 'file:///a.pdf', { loading: false })).toBe(list)
    })

    it('does not mistake two photos not read yet for the same one', () => {
        expect(fitAttachments([photo], [galleryAttachment({ id: 'photo-2', video: false }), photo]).attachments.map(attachment => attachment.id)).toEqual(['photo-1', 'photo-2'])
    })
})

describe('attachFailureMessage', () => {
    const dropped = 'The connection dropped while the files were sending. Try again on a steadier connection.'

    it("gives the hub's own words when it refused the file", () => {
        expect(attachFailureMessage(new ApiError(413, 'brief.zip is over 100 MB.', { error: 'brief.zip is over 100 MB.' }))).toBe('brief.zip is over 100 MB.')
    })

    it('says the connection dropped when a proxy cut the upload without an answer of the hub', () => {
        expect(attachFailureMessage(new ApiError(499, 'Upload failed with 499', null))).toBe(dropped)
    })

    it('says the connection dropped when a proxy timed out reading the upload', () => {
        expect(attachFailureMessage(new ApiError(408, 'Upload failed with 408', null))).toBe(dropped)
    })

    it('gives the status when a proxy answered without words of the hub', () => {
        expect(attachFailureMessage(new ApiError(502, 'Upload failed with 502', null))).toBe('Upload failed with 502')
    })

    it('says the connection dropped when the phone lost the server', () => {
        expect(attachFailureMessage(new TypeError('Network request failed'))).toBe(dropped)
    })
})
