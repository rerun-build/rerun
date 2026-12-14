import { MAX_UPLOAD_FILE_BYTES } from '@rerun/contracts'

import { ApiError } from '@/api/client'

import { attachFailureMessage, fitAttachments, imageAttachment, isImage, MAX_ATTACHMENTS, type ComposerAttachment } from './attachments'

jest.mock('@/api/uploads', () => ({ uploadChatFile: jest.fn() }))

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
