import { Image } from 'expo-image'
import { useEffect } from 'react'
import { useWindowDimensions } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated'

import { usePageRoom } from './page-room'

const MAX_SCALE = 4
const DOUBLE_TAP_SCALE = 2.5
const DISMISS_DISTANCE = 120

// How far a zoomed photo moves along one axis before the edge of its frame is back where it sits unzoomed.
export function clampTranslation(value: number, size: number, zoom: number) {
    'worklet'
    const bound = (size * (zoom - 1)) / 2
    return Math.min(bound, Math.max(-bound, value))
}

type ZoomableImageProps = {
    uri: string
    headers?: Record<string, string>
    // Off screen in the pager: its zoom resets so the page comes back whole.
    active: boolean
    onZoomChange: (zoomed: boolean) => void
    onDismiss: () => void
    // How far the page is dragged down, for the backdrop to fade with it.
    onDrag: (progress: number) => void
}

/**
 * One photo of the viewer: pinch or double-tap to zoom, drag to look around once zoomed, drag down
 * to close while it is not. Paging between photos is the pager's, which only scrolls while the photo
 * is at its own size.
 */
export function ZoomableImage({ uri, headers, active, onZoomChange, onDismiss, onDrag }: ZoomableImageProps) {
    const { width, height } = useWindowDimensions()
    const room = usePageRoom()
    const photoHeight = height - room.paddingTop - room.paddingBottom
    const centerY = room.paddingTop + photoHeight / 2
    const scale = useSharedValue(1)
    const savedScale = useSharedValue(1)
    const x = useSharedValue(0)
    const y = useSharedValue(0)
    const savedX = useSharedValue(0)
    const savedY = useSharedValue(0)
    const dismissY = useSharedValue(0)

    useEffect(() => {
        if (active) return
        scale.set(1)
        savedScale.set(1)
        x.set(0)
        y.set(0)
        savedX.set(0)
        savedY.set(0)
    }, [active, scale, savedScale, x, y, savedX, savedY])

    const settle = (zoom: number) => {
        'worklet'
        runOnJS(onZoomChange)(zoom > 1.01)
    }

    const pinch = Gesture.Pinch()
        .onUpdate(event => {
            scale.set(Math.min(MAX_SCALE, Math.max(1, savedScale.get() * event.scale)))
        })
        .onEnd(() => {
            savedScale.set(scale.get())
            if (scale.get() <= 1.01) {
                x.set(withTiming(0))
                y.set(withTiming(0))
                savedX.set(0)
                savedY.set(0)
            }
            settle(scale.get())
        })

    // Zoomed in, a drag moves the photo; at its own size, a vertical drag takes it away.
    const pan = Gesture.Pan()
        .activeOffsetY([-12, 12])
        .failOffsetX([-24, 24])
        .onUpdate(event => {
            if (savedScale.get() > 1.01) {
                x.set(clampTranslation(savedX.get() + event.translationX, width, scale.get()))
                y.set(clampTranslation(savedY.get() + event.translationY, photoHeight, scale.get()))
                return
            }
            dismissY.set(Math.max(0, event.translationY))
            runOnJS(onDrag)(Math.min(1, dismissY.get() / (DISMISS_DISTANCE * 2)))
        })
        .onEnd(() => {
            if (savedScale.get() > 1.01) {
                savedX.set(x.get())
                savedY.set(y.get())
                return
            }
            if (dismissY.get() > DISMISS_DISTANCE) {
                runOnJS(onDismiss)()
                return
            }
            dismissY.set(withSpring(0))
            runOnJS(onDrag)(0)
        })

    // Once zoomed, a horizontal drag also moves the photo rather than paging.
    const zoomedPan = Gesture.Pan()
        .manualActivation(true)
        .onTouchesMove((_, manager) => {
            if (savedScale.get() > 1.01) manager.activate()
            else manager.fail()
        })
        .onUpdate(event => {
            x.set(clampTranslation(savedX.get() + event.translationX, width, scale.get()))
            y.set(clampTranslation(savedY.get() + event.translationY, photoHeight, scale.get()))
        })
        .onEnd(() => {
            savedX.set(x.get())
            savedY.set(y.get())
        })

    const doubleTap = Gesture.Tap()
        .numberOfTaps(2)
        .onEnd(event => {
            const zoomIn = savedScale.get() <= 1.01
            const next = zoomIn ? DOUBLE_TAP_SCALE : 1
            const targetX = zoomIn ? clampTranslation((width / 2 - event.x) * (next - 1), width, next) : 0
            const targetY = zoomIn ? clampTranslation((centerY - event.y) * (next - 1), photoHeight, next) : 0
            scale.set(withTiming(next))
            x.set(withTiming(targetX))
            y.set(withTiming(targetY))
            savedScale.set(next)
            savedX.set(targetX)
            savedY.set(targetY)
            settle(next)
        })

    const style = useAnimatedStyle(() => ({
        transform: [{ translateX: x.get() }, { translateY: y.get() + dismissY.get() }, { scale: scale.get() * (1 - Math.min(0.25, dismissY.get() / 1600)) }],
    }))

    return (
        <GestureDetector gesture={Gesture.Simultaneous(pinch, Gesture.Exclusive(zoomedPan, pan), doubleTap)}>
            <Animated.View style={[{ width, height, ...room, transformOrigin: [width / 2, centerY, 0] }, style]}>
                <Image source={{ uri, headers }} contentFit="contain" transition={150} style={{ width, height: photoHeight }} />
            </Animated.View>
        </GestureDetector>
    )
}
