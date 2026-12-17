import { MAX_UPLOAD_FILE_BYTES } from '@rerun/contracts'

import { ApiError } from '@/api/client'
import { uploadChatFile } from '@/api/uploads'

import { attachFailureMessage, fitAttachments, imageAttachment, isImage, libraryAttachment, MAX_ATTACHMENTS, uploadAttachments, type ComposerAttachment } from './attachments'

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

describe('uploadAttachments', () => {
    it('sends the files one after the other, each once the one before has arrived, and names them in order', async () => {
        const arrivals: ((path: string) => void)[] = []
        jest.mocked(uploadChatFile).mockImplementation(() => new Promise<string>(resolve => arrivals.push(resolve)))
        const sent = uploadAttachments({ accessToken: 'jwt', workspaceId: 7 }, 'agent-1', [file('a.mp4'), file('b.mp4')])
        await Promise.resolve()
        expect(uploadChatFile).toHaveBeenCalledTimes(1)
        arrivals[0]('chat-uploads/a.mp4')
        await new Promise(resolve => setTimeout(resolve, 0))
        expect(uploadChatFile).toHaveBeenCalledTimes(2)
        arrivals[1]('chat-uploads/b.mp4')
        await expect(sent).resolves.toMatchObject({ paths: ['chat-uploads/a.mp4', 'chat-uploads/b.mp4'] })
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
