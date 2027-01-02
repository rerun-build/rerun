import { render, screen } from '@testing-library/react-native'
import { Dimensions, StyleSheet } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'

import { GLASS_BUTTON_SIZE } from '@/components/ui/GlassButton'
import { clampTranslation, ZoomableImage } from '@/components/viewer/ZoomableImage'
import { spacing } from '@/theme/tokens'

const mockInsets = { top: 62, right: 0, bottom: 34, left: 0 }
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => mockInsets }))
jest.mock('expo-image', () => {
    const { View: MockView } = jest.requireActual('react-native')
    return { Image: ({ style }: { style: object }) => <MockView testID="photo" style={style} /> }
})

async function renderPhoto() {
    await render(
        <GestureHandlerRootView>
            <ZoomableImage uri="https://hub/tall.png" active onZoomChange={jest.fn()} onDismiss={jest.fn()} onDrag={jest.fn()} />
        </GestureHandlerRootView>
    )
    const photo = screen.getByTestId('photo')
    const { height: photoHeight } = StyleSheet.flatten(photo.props.style)
    const { height: pageHeight, paddingTop = 0, paddingBottom = 0, transformOrigin } = StyleSheet.flatten(photo.parent?.props.style)
    const photoTop = paddingTop + (pageHeight - paddingTop - paddingBottom - photoHeight) / 2
    return { pageHeight, photoTop, photoHeight, transformOrigin }
}

describe('ZoomableImage', () => {
    it('fits the photo between the bar of the viewer and the bottom of the screen', async () => {
        const { pageHeight, photoTop, photoHeight } = await renderPhoto()

        expect(pageHeight).toBe(Dimensions.get('window').height)
        expect(photoTop).toBeGreaterThanOrEqual(mockInsets.top + spacing.sm + GLASS_BUTTON_SIZE)
        expect(photoTop + photoHeight).toBeLessThanOrEqual(pageHeight - mockInsets.bottom)
    })

    it('zooms from the centre of the photo, so a pinch leaves it in place', async () => {
        const { photoTop, photoHeight, transformOrigin } = await renderPhoto()

        expect(transformOrigin).toEqual([Dimensions.get('window').width / 2, photoTop + photoHeight / 2, 0])
    })

    it('stops a zoomed photo with its edges where they were at its own size, never past them', () => {
        const size = 714
        const zoom = 2.5
        const edgeAt = (edge: number, translation: number) => size / 2 + (edge - size / 2) * zoom + translation

        expect(edgeAt(0, clampTranslation(10_000, size, zoom))).toBeCloseTo(0)
        expect(edgeAt(size, clampTranslation(-10_000, size, zoom))).toBeCloseTo(size)
        expect(clampTranslation(40, size, zoom)).toBe(40)
        expect(clampTranslation(40, size, 1)).toBeCloseTo(0)
    })
})
