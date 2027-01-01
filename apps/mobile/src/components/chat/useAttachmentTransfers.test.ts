import { MAX_UPLOAD_FILE_BYTES } from '@rerun/contracts'
import { act, renderHook } from '@testing-library/react-native'
import { Alert } from 'react-native'

import { readGalleryItem, releaseGalleryItem, type GalleryFile } from '@/chat/attach-gallery'

import { galleryAttachment, type ComposerAttachment } from './attachments'
import { useComposerAttachments, type UploadAttachment } from './useAttachmentTransfers'

jest.mock('@/chat/attach-gallery', () => ({ readGalleryItem: jest.fn(), releaseGalleryItem: jest.fn() }))

const file = (name: string): ComposerAttachment => ({ uri: `file:///${name}`, name, mimeType: 'application/pdf' })
const read = (name: string, size = 10): GalleryFile => ({ uri: `file:///${name}`, name, mimeType: 'image/jpeg', size })

type Sent = { name: string; signal: AbortSignal; arrive: (path: string) => void; fail: (error: Error) => void }

async function setup() {
    const sent: Sent[] = []
    const upload: UploadAttachment = (attachment, signal) =>
        new Promise((arrive, fail) => {
            sent.push({ name: attachment.name, signal, arrive, fail })
            signal.addEventListener('abort', () => fail(new Error('aborted')))
        })
    const hook = await renderHook(() => useComposerAttachments(upload))
    const attach = (...added: ComposerAttachment[]) => act(async () => hook.result.current.setAttachments(current => [...current, ...added]))
    const shown = () => hook.result.current.attachments
    return { ...hook, sent, attach, shown }
}

describe('useComposerAttachments', () => {
    beforeEach(() => jest.clearAllMocks())

    it('sends a file as soon as it is attached, one after the other', async () => {
        const { sent, attach, shown } = await setup()
        await attach(file('a.pdf'), file('b.pdf'))
        expect(sent.map(({ name }) => name)).toEqual(['a.pdf'])
        expect(shown().map(({ loading }) => loading)).toEqual([true, true])
        await act(async () => sent[0].arrive('chat-uploads/a.pdf'))
        expect(sent.map(({ name }) => name)).toEqual(['a.pdf', 'b.pdf'])
        expect(shown().map(({ loading }) => loading)).toEqual([false, true])
    })

    it('hands the message what already landed without sending it again', async () => {
        const { result, sent, attach } = await setup()
        await attach(file('a.pdf'))
        await act(async () => sent[0].arrive('chat-uploads/a.pdf'))
        await act(async () => expect(await result.current.takeAll()).toEqual([{ file: file('a.pdf'), path: 'chat-uploads/a.pdf' }]))
        expect(sent).toHaveLength(1)
    })

    it('shows a photo of the gallery once the phone has read it, then sends it under its name', async () => {
        jest.mocked(readGalleryItem).mockResolvedValue(read('IMG_1.jpg'))
        const { sent, attach, shown } = await setup()
        await attach(galleryAttachment({ id: 'photo-1', video: false }))
        expect(shown()[0]).toMatchObject({ id: 'photo-1', uri: 'file:///IMG_1.jpg', loading: true })
        expect(sent[0].name).toBe('IMG_1.jpg')
    })

    it('stops sending a file taken out, lets go of its copy and goes on with the next', async () => {
        jest.mocked(readGalleryItem).mockResolvedValue(read('IMG_1.jpg'))
        const { result, sent, attach } = await setup()
        await attach(galleryAttachment({ id: 'photo-1', video: false }), file('b.pdf'))
        await act(async () => result.current.setAttachments(current => current.slice(1)))
        expect(releaseGalleryItem).toHaveBeenCalledWith('photo-1')
        expect(sent.at(-1)?.name).toBe('b.pdf')
        expect(sent.filter(({ name }) => name === 'IMG_1.jpg').every(({ signal }) => signal.aborted)).toBe(true)
    })

    it('never sends a photo taken out while the phone was still reading it', async () => {
        let arrive: (value: GalleryFile) => void = () => {}
        jest.mocked(readGalleryItem).mockReturnValue(new Promise(resolve => (arrive = resolve)))
        const { result, sent, attach, shown } = await setup()
        await attach(galleryAttachment({ id: 'photo-1', video: false }))
        await act(async () => result.current.setAttachments([]))
        await act(async () => arrive(read('IMG_1.jpg')))
        expect(sent).toHaveLength(0)
        expect(shown()).toEqual([])
    })

    it('says nothing of a failure until the message leaves, which tries again', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
        const { result, sent, attach, shown } = await setup()
        await attach(file('a.pdf'))
        await act(async () => sent[0].fail(new Error('Network request failed')))
        expect(shown()[0].loading).toBe(false)
        expect(alert).not.toHaveBeenCalled()

        let settled: Promise<unknown> = Promise.resolve()
        await act(async () => {
            settled = result.current.takeAll()
        })
        await act(async () => sent[1].arrive('chat-uploads/a.pdf'))
        await expect(settled).resolves.toMatchObject([{ path: 'chat-uploads/a.pdf' }])
        alert.mockRestore()
    })

    it('fails the message when a file fails again', async () => {
        const { result, sent, attach } = await setup()
        await attach(file('a.pdf'))
        let outcome: unknown
        await act(async () => {
            void result.current.takeAll().catch((error: unknown) => (outcome = error))
        })
        await act(async () => sent[0].fail(new Error('Network request failed')))
        expect(outcome).toEqual(new Error('Network request failed'))
    })

    it('leaves out a video over the limit once its size is known, and says so', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
        jest.mocked(readGalleryItem).mockResolvedValue({ ...read('long.mp4', MAX_UPLOAD_FILE_BYTES + 1), mimeType: 'video/mp4' })
        const { sent, attach, shown } = await setup()
        await attach(galleryAttachment({ id: 'video-1', video: true }))
        expect(shown()).toEqual([])
        expect(sent).toHaveLength(0)
        expect(alert).toHaveBeenCalledWith('This file is too large', expect.stringContaining('long.mp4'))
        alert.mockRestore()
    })

    it('keeps the copies of what was sent, which the bubble shows, and drops the rest on leaving', async () => {
        jest.mocked(readGalleryItem).mockImplementation(async id => read(`${id}.jpg`))
        const { result, sent, attach, unmount } = await setup()
        await attach(galleryAttachment({ id: 'sent', video: false }))
        await act(async () => sent[0].arrive('chat-uploads/sent.jpg'))
        await act(async () => void (await result.current.takeAll()))
        await attach(galleryAttachment({ id: 'left', video: false }))
        await unmount()
        expect(jest.mocked(releaseGalleryItem).mock.calls).toEqual([['left']])
    })
})
