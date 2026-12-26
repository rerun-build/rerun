import type { File } from 'expo-file-system'
import { useCallback, useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { PixelRatio, Platform } from 'react-native'
import type Svg from 'react-native-svg'

import { FestiveProvider } from '@/components/festive/festive'
import { useAnsweredStickerIcons } from '@/data/sticker-icons'

import type { FaceLook } from './crew-props'

// The buddy grows into place when it mounts: drawn before then, the picture would catch it halfway.
const FACE_SETTLE_MS = 900

// iOS reads the size of the picture in points and crops it to the drawing; Android reads pixels and fits the
// drawing into them, so it needs the screen's density to stay sharp.
const exportSizeOf = (size: number) => (Platform.OS === 'android' ? PixelRatio.getPixelSizeForLayoutSize(size) : size)

// Draws one buddy off screen and keeps it as a picture, for what cannot draw it itself: a widget renders
// SwiftUI or Compose, the watch SwiftUI, not the app's SVG. `children` draws it on the Svg it is handed.
export function FacePicture({ file, size, onSaved, onDone, children }: { file: File; size: number; onSaved?: () => void; onDone: (uri: string) => void; children: (svgRef: RefObject<Svg | null>) => ReactNode }) {
    const svg = useRef<Svg>(null)
    const callbacks = useRef({ onSaved, onDone })
    useEffect(() => {
        callbacks.current = { onSaved, onDone }
    })
    useEffect(() => {
        const timer = setTimeout(() => {
            const drawing = svg.current
            if (!drawing) return callbacks.current.onDone(file.uri)
            const exported = exportSizeOf(size)
            drawing.toDataURL(
                base64 => {
                    file.write(base64, { encoding: 'base64' })
                        .then(() => callbacks.current.onSaved?.())
                        .catch(error => console.warn('[widgets] a face was not saved', error))
                        .finally(() => callbacks.current.onDone(file.uri))
                },
                { width: exported, height: exported }
            )
        }, FACE_SETTLE_MS)
        return () => clearTimeout(timer)
    }, [file, size])
    // A face stays on the home screen and the wrist long after the season: never in a Santa hat.
    return <FestiveProvider dressed={false}>{children(svg)}</FestiveProvider>
}

// Whether a face in this look can be drawn now: one whose sticker's icon the hub has not answered yet waits.
export function useFaceDrawable(): (look: FaceLook) => boolean {
    const answeredIcons = useAnsweredStickerIcons()
    return useCallback(
        (look: FaceLook) => {
            const sticker = look?.sticker
            return sticker?.kind !== 'icon' || answeredIcons.has(sticker.icon)
        },
        [answeredIcons]
    )
}
