import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { useState } from 'react'
import { Platform, Pressable, Text, View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaProvider } from 'react-native-safe-area-context'

import type { GalleryItem } from '@/chat/attach-gallery'

import { MAX_ATTACHMENTS, type ComposerAttachment } from '../attachments'
import { useAttachmentPicker } from '../useAttachmentPicker'
import { AttachPanelScope } from './AttachPanel'

// The mock's shared values never move: the panel is up as soon as it opens.
jest.mock('react-native-reanimated', () => {
    const { useEffect } = jest.requireActual<typeof import('react')>('react')
    return { ...jest.requireActual('react-native-reanimated/mock'), useReducedMotion: () => false, useAnimatedReaction: (_: unknown, react: (up: boolean) => void) => useEffect(() => react(true)) }
})
const mockGallery = { embedded: true }
jest.mock('@/chat/attach-gallery', () => ({
    get GALLERY_EMBEDDED() {
        return mockGallery.embedded
    },
    holdGalleryItem: jest.fn(),
    releaseGalleryItem: jest.fn(),
}))
let mockPick: ((items: GalleryItem[]) => void) | null = null
jest.mock('./Gallery', () => ({
    GALLERY_REOPENS_PICKED: true,
    Gallery: ({ mode, onPick }: { mode: string; onPick: (items: GalleryItem[]) => void }) => {
        const { Text: MockText } = jest.requireActual<typeof import('react-native')>('react-native')
        mockPick = onPick
        return <MockText>{`gallery ${mode}`}</MockText>
    },
}))
jest.mock('@/components/ui/GlassButton', () => {
    const { Pressable: MockPressable } = jest.requireActual<typeof import('react-native')>('react-native')
    return { GlassButton: ({ label, onPress }: { label: string; onPress: () => void }) => <MockPressable accessibilityLabel={label} onPress={onPress} /> }
})
const mockPermission = { granted: true }
const mockRequest = jest.fn(async () => mockPermission)
jest.mock('expo-camera', () => ({ CameraView: () => null, useCameraPermissions: () => [mockPermission, mockRequest] }))
jest.mock('expo-router', () => ({ useFocusEffect: () => {} }))
type PhotoAccess = { status: 'undetermined' | 'granted' | 'denied'; accessPrivileges: 'all' | 'limited' | 'none' }
const NEVER_ASKED: PhotoAccess = { status: 'undetermined', accessPrivileges: 'none' }
const ALL: PhotoAccess = { status: 'granted', accessPrivileges: 'all' }
const LIMITED: PhotoAccess = { status: 'granted', accessPrivileges: 'limited' }
const REFUSED: PhotoAccess = { status: 'denied', accessPrivileges: 'none' }
const mockReadPhotoAccess = jest.fn(async () => ALL)
const mockAskPhotoAccess = jest.fn(async () => ALL)
jest.mock('@/lib/media-library', () => ({ mediaLibrary: { getPermissionsAsync: () => mockReadPhotoAccess(), requestPermissionsAsync: () => mockAskPhotoAccess() } }))
const mockPickPhotos = jest.fn(async () => ({ canceled: false, assets: [{ uri: 'file:///system.jpg', type: 'image' }] }))
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: () => mockPickPhotos(), UIImagePickerPreferredAssetRepresentationMode: { Compatible: 'compatible' } }))
const mockPickFiles = jest.fn()
jest.mock('expo-document-picker', () => ({ getDocumentAsync: () => mockPickFiles() }))

const photo = (id: string): GalleryItem => ({ id, video: false })
const pdf = (index: number): ComposerAttachment => ({ uri: `file:///${index}.pdf`, name: `${index}.pdf`, mimeType: 'application/pdf' })
const onCommand = jest.fn()
const actions = [{ key: '@', label: 'Mention', icon: 'users' as const, onPress: onCommand }]

function Opener({ initial, focus }: { initial: ComposerAttachment[]; focus?: () => void }) {
    const [attachments, setAttachments] = useState(initial)
    const { panel } = useAttachmentPicker(attachments, setAttachments, { focus, actions })
    return (
        <View>
            <Pressable accessibilityLabel="plus" onPress={panel?.toggle} />
            <Text>{`attached ${attachments.map(({ id, uri }) => id ?? uri).join(',')}`}</Text>
        </View>
    )
}

const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms))

async function open({ initial = [], focus }: { initial?: ComposerAttachment[]; focus?: () => void } = {}) {
    await render(
        <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, bottom: 34, left: 0, right: 0 } }}>
            <GestureHandlerRootView>
                <AttachPanelScope topBar={0}>
                    <Opener initial={initial} focus={focus} />
                </AttachPanelScope>
            </GestureHandlerRootView>
        </SafeAreaProvider>
    )
    await fireEvent.press(screen.getByLabelText('plus'))
    await wait(1)
}

describe('the attach panel', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        jest.clearAllMocks()
        mockGallery.embedded = true
        mockPermission.granted = true
        mockReadPhotoAccess.mockResolvedValue(ALL)
        mockAskPhotoAccess.mockResolvedValue(ALL)
    })
    afterEach(() => jest.useRealTimers())

    it('attaches what was picked, in order, and closes with no keyboard to come back', async () => {
        await open()
        await act(async () => mockPick?.([photo('b'), photo('a')]))
        await fireEvent.press(screen.getByLabelText('Attach 2 items'))
        expect(screen.getByText('attached b,a')).toBeTruthy()
        await wait(1000)
        expect(screen.queryByTestId('attach-panel')).toBeNull()
    })

    it('closes even when the field it gives the hand back to brings no keyboard up', async () => {
        const focus = jest.fn()
        await open({ focus })
        await act(async () => mockPick?.([photo('a')]))
        await fireEvent.press(screen.getByLabelText('Attach 1 item'))
        // Android's window is still taking the focus back from the gallery.
        expect(focus).toHaveBeenCalledTimes(Platform.OS === 'android' ? 0 : 1)
        await wait(150)
        expect(focus).toHaveBeenCalledTimes(1)
        expect(screen.getByTestId('attach-panel')).toBeTruthy()
        await wait(2000)
        expect(screen.queryByTestId('attach-panel')).toBeNull()
    })

    it('stays open when opened again while it was closing', async () => {
        await open()
        await fireEvent.press(screen.getByLabelText('plus'))
        await wait(350)
        expect(screen.queryByTestId('attach-panel')).toBeNull()
        await fireEvent.press(screen.getByLabelText('plus'))
        await wait(2000)
        expect(screen.getByText('gallery strip')).toBeTruthy()
    })

    it('grows the photos into the grid and comes back to the tray, the selection kept', async () => {
        await open()
        await act(async () => mockPick?.([photo('a')]))
        await fireEvent.press(screen.getByLabelText('All photos'))
        expect(screen.getByText('gallery grid')).toBeTruthy()
        await fireEvent.press(screen.getByLabelText('Back'))
        expect(screen.getByText('gallery strip')).toBeTruthy()
        expect(screen.getByLabelText('Attach 1 item')).toBeTruthy()
    })

    it('offers no more photo, camera nor file once the message is full', async () => {
        await open({ initial: Array.from({ length: MAX_ATTACHMENTS }, (_, index) => pdf(index)) })
        expect(screen.queryByText('gallery strip')).toBeNull()
        for (const label of ['Camera', 'All photos', 'Files']) expect(screen.getByLabelText(label)).toBeDisabled()
    })

    it('offers neither camera nor file once what is picked fills the message, and still lets a photo go', async () => {
        await open({ initial: Array.from({ length: MAX_ATTACHMENTS - 2 }, (_, index) => pdf(index)) })
        await act(async () => mockPick?.([photo('a'), photo('b')]))
        for (const label of ['Camera', 'Files']) expect(screen.getByLabelText(label)).toBeDisabled()
        expect(screen.getByLabelText('All photos')).toBeEnabled()
        await act(async () => mockPick?.([photo('a')]))
        for (const label of ['Camera', 'Files']) expect(screen.getByLabelText(label)).toBeEnabled()
    })

    it('attaches the photos picked along with the files', async () => {
        mockPickFiles.mockResolvedValue({ canceled: false, assets: [{ uri: 'file:///a.pdf', name: 'a.pdf' }] })
        await open()
        await act(async () => mockPick?.([photo('a')]))
        await fireEvent.press(screen.getByLabelText('Files'))
        expect(screen.getByText('attached a,file:///a.pdf')).toBeTruthy()
    })

    it('keeps the photos picked when no file is', async () => {
        mockPickFiles.mockResolvedValue({ canceled: true, assets: null })
        await open()
        await act(async () => mockPick?.([photo('a')]))
        await fireEvent.press(screen.getByLabelText('Files'))
        expect(screen.getByText('attached')).toBeTruthy()
        expect(screen.getByLabelText('Attach 1 item')).toBeTruthy()
    })

    it('attaches the photos picked when a command is', async () => {
        await open()
        await act(async () => mockPick?.([photo('a')]))
        await fireEvent.press(screen.getByLabelText('Mention'))
        expect(onCommand).toHaveBeenCalledTimes(1)
        expect(screen.getByText('attached a')).toBeTruthy()
    })

    it('says the camera is off, with the way to the settings, when it was refused', async () => {
        mockPermission.granted = false
        await open()
        expect(mockRequest).not.toHaveBeenCalled()
        await fireEvent.press(screen.getByLabelText('Camera'))
        expect(mockRequest).toHaveBeenCalledTimes(1)
        expect(screen.getByText('Camera access is off')).toBeTruthy()
        expect(screen.getByText('Open Settings')).toBeTruthy()
    })

    if (Platform.OS === 'ios') {
        it('offers to show the recent photos, without asking on its own, until the person lets the app see them', async () => {
            mockReadPhotoAccess.mockResolvedValue(NEVER_ASKED)
            await open()
            expect(screen.queryByText('gallery strip')).toBeNull()
            expect(mockAskPhotoAccess).not.toHaveBeenCalled()
            expect(screen.getAllByLabelText('All photos')).toHaveLength(1)
            await fireEvent.press(screen.getByLabelText('Show recent photos'))
            expect(screen.getByText('gallery strip')).toBeTruthy()
            expect(screen.queryByLabelText('Show recent photos')).toBeNull()
        })

        it.each([
            ['refused', REFUSED],
            ['only a few photos', LIMITED],
        ])('opens all the photos as soon as iOS is answered: %s', async (_, answer) => {
            mockReadPhotoAccess.mockResolvedValue(NEVER_ASKED)
            mockAskPhotoAccess.mockResolvedValue(answer)
            await open()
            await fireEvent.press(screen.getByLabelText('Show recent photos'))
            expect(screen.getByText('gallery grid')).toBeTruthy()
            await fireEvent.press(screen.getByLabelText('Back'))
            expect(screen.queryByText('gallery strip')).toBeNull()
            expect(screen.getAllByLabelText('All photos')).toHaveLength(1)
            await fireEvent.press(screen.getByLabelText('All photos'))
            await act(async () => mockPick?.([photo('a')]))
            await fireEvent.press(screen.getByLabelText('Attach 1 item'))
            expect(screen.getByText('attached a')).toBeTruthy()
        })

        it('stays closed when it was closed while iOS was asking', async () => {
            mockReadPhotoAccess.mockResolvedValue(NEVER_ASKED)
            let answer: (access: PhotoAccess) => void = () => {}
            mockAskPhotoAccess.mockReturnValue(new Promise(resolve => (answer = resolve)))
            await open()
            await fireEvent.press(screen.getByLabelText('Show recent photos'))
            await fireEvent.press(screen.getByLabelText('plus'))
            await wait(1000)
            expect(screen.queryByTestId('attach-panel')).toBeNull()
            await act(async () => answer(LIMITED))
            expect(screen.queryByTestId('attach-panel')).toBeNull()
        })

        it('still leads to all the photos when the access cannot be read', async () => {
            mockReadPhotoAccess.mockRejectedValue(new Error('no answer'))
            await open()
            await fireEvent.press(screen.getByLabelText('All photos'))
            expect(screen.getByText('gallery grid')).toBeTruthy()
        })

        it('offers no photo in the place of the row once the message is full', async () => {
            mockReadPhotoAccess.mockResolvedValue(NEVER_ASKED)
            await open({ initial: Array.from({ length: MAX_ATTACHMENTS }, (_, index) => pdf(index)) })
            expect(screen.getByLabelText('Show recent photos')).toBeDisabled()
        })
    } else {
        it('shows the recent photos without reading nor asking for the access', async () => {
            await open()
            expect(screen.getByText('gallery strip')).toBeTruthy()
            expect(mockReadPhotoAccess).not.toHaveBeenCalled()
            expect(mockAskPhotoAccess).not.toHaveBeenCalled()
        })
    }

    it('opens the picker of the system where the gallery cannot be drawn in the app', async () => {
        mockGallery.embedded = false
        await open()
        await fireEvent.press(screen.getByLabelText('All photos'))
        expect(screen.getByText('attached file:///system.jpg')).toBeTruthy()
        await wait(1000)
        expect(screen.queryByTestId('attach-panel')).toBeNull()
    })
})
