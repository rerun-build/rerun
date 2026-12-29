import { useEffect } from 'react'
import { Keyboard } from 'react-native'
import { KeyboardState, useAnimatedKeyboard, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useSharedValue, type SharedValue } from 'react-native-reanimated'

import { spacing } from '@/theme/tokens'

const moves = (state: KeyboardState) => {
    'worklet'
    return state === KeyboardState.OPENING || state === KeyboardState.CLOSING
}

// Once the keyboard is open, Reanimated (Keyboard.updateHeight, 4.7) drops a height of 0 read off the
// insets at rest: a keyboard gone without its animation (its process killed) keeps its height, and the
// chat keeps an empty keyboard's room under an answer card (RER-1065). React Native, which reads the
// insets of the root view, says when it is gone: the height is 0 from then until the keyboard moves
// again. The rise stays Reanimated's alone, on the UI thread, whatever the JS thread is doing.
export function useKeyboardHeight() {
    const keyboard = useAnimatedKeyboard()
    const gone = useSharedValue(!Keyboard.isVisible())
    useAnimatedReaction(
        () => moves(keyboard.state.value),
        moving => {
            if (moving) gone.set(false)
        }
    )
    useEffect(() => {
        const subscriptions = [Keyboard.addListener('keyboardDidShow', () => gone.set(false)), Keyboard.addListener('keyboardDidHide', () => gone.set(true))]
        return () => subscriptions.forEach(subscription => subscription.remove())
    }, [gone])
    const height = useDerivedValue(() => (!moves(keyboard.state.value) && gone.value ? 0 : keyboard.height.value))
    return { height }
}

// Android has no scroll inset to give back the top of a slid thread: the chat makes room for the
// keyboard by its padding.
export const LIFTS_BY_SLIDING = false

export const raiseOf = (_keyboardHeight: number, _bottomInset: number) => 0

export function useKeyboardLift(height: SharedValue<number>, bottomInset: number, _slides = true) {
    return useAnimatedStyle(() => ({ paddingBottom: Math.max(height.value + spacing.sm, bottomInset) }))
}

export function useRaiseAtRest(_bottomInset: number): number {
    return 0
}
