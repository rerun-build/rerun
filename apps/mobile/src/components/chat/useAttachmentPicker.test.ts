import { MAX_UPLOAD_FILE_BYTES } from '@rerun/contracts'
import { act, renderHook } from '@testing-library/react-native'
import * as DocumentPicker from 'expo-document-picker'
import * as ImagePicker from 'expo-image-picker'
import { Alert } from 'react-native'

import { AttachPanelProvider, useAttachPanel } from './attach/AttachPanelProvider'
import type { ComposerAttachment } from './attachments'
import { useAttachmentPicker } from './useAttachmentPicker'

jest.mock('@/api/uploads', () => ({ uploadChatFile: jest.fn() }))
jest.mock('expo-router', () => ({ useFocusEffect: () => {} }))
jest.mock('expo-document-picker', () => ({ getDocumentAsync: jest.fn() }))
jest.mock('expo-image-picker', () => ({
    launchImageLibraryAsync: jest.fn(),
    UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' },
}))

const library = jest.mocked(ImagePicker.launchImageLibraryAsync)

async function pickFromLibrary(assets: Partial<ImagePicker.ImagePickerAsset>[]) {
    library.mockResolvedValue({ canceled: false, assets: assets as ImagePicker.ImagePickerAsset[] })
    const onChange = jest.fn<void, [ComposerAttachment[]]>()
    const { result } = await renderHook(() => ({ picker: useAttachmentPicker([], onChange), panel: useAttachPanel() }), { wrapper: AttachPanelProvider })
    await act(async () => result.current.picker.panel.toggle())
    return {
        pick: () =>
            act(async () => {
                await result.current.panel.target()?.pickPhotos()
            }),
        onChange,
    }
}

describe('picking from the phone’s gallery', () => {
    beforeEach(() => jest.clearAllMocks())

    it('offers the videos of the gallery next to the photos', async () => {
        const { pick } = await pickFromLibrary([])
        await pick()
        expect(library).toHaveBeenCalledWith(expect.objectContaining({ mediaTypes: ['images', 'videos'] }))
    })

    it('attaches a video as a video, under its own name', async () => {
        const { pick, onChange } = await pickFromLibrary([{ uri: 'file:///cache/ImagePicker/3f2a.mp4', type: 'video', mimeType: 'video/mp4', fileName: 'PXL_20261216_133532952.mp4', fileSize: 42_000_000 }])
        await pick()
        expect(onChange).toHaveBeenCalledWith([{ uri: 'file:///cache/ImagePicker/3f2a.mp4', name: 'PXL_20261216_133532952.mp4', mimeType: 'video/mp4', size: 42_000_000 }])
    })

    it('still attaches a photo as a JPEG named after its file', async () => {
        const { pick, onChange } = await pickFromLibrary([{ uri: 'file:///cache/ImagePicker/IMG_1.jpg', type: 'image', mimeType: 'image/png', fileName: 'poster.png', fileSize: 2_456_369 }])
        await pick()
        expect(onChange).toHaveBeenCalledWith([{ uri: 'file:///cache/ImagePicker/IMG_1.jpg', name: 'IMG_1.jpg', mimeType: 'image/jpeg', size: 2_456_369 }])
    })

    it('says a video over the upload limit is too large, and leaves it out', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
        const { pick, onChange } = await pickFromLibrary([{ uri: 'file:///cache/ImagePicker/long.mp4', type: 'video', mimeType: 'video/mp4', fileName: 'long.mp4', fileSize: MAX_UPLOAD_FILE_BYTES + 1 }])
        await pick()
        expect(alert).toHaveBeenCalledWith('This file is too large', expect.stringContaining('long.mp4'))
        expect(onChange).toHaveBeenCalledWith([])
        alert.mockRestore()
    })
})

describe('picking files', () => {
    it('hands over what goes ahead of them in the same change, for a second one not to write over the first', async () => {
        jest.mocked(DocumentPicker.getDocumentAsync).mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///a.pdf', name: 'a.pdf', lastModified: 0 }] })
        const onChange = jest.fn<void, [ComposerAttachment[]]>()
        const { result } = await renderHook(() => ({ picker: useAttachmentPicker([], onChange), panel: useAttachPanel() }), { wrapper: AttachPanelProvider })
        await act(async () => result.current.picker.panel.toggle())
        await act(async () => {
            await result.current.panel.target()?.pickFiles(() => [{ id: 'photo', uri: '', name: '', mimeType: 'image/jpeg' }])
        })
        expect(onChange).toHaveBeenCalledTimes(1)
        expect(onChange.mock.calls[0][0].map(({ id, uri }) => id ?? uri)).toEqual(['photo', 'file:///a.pdf'])
    })
})
