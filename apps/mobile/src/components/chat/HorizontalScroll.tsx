import { useMemo, type ReactNode } from 'react'
import { ScrollView, View, type ScrollViewProps } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import type { SharedValue } from 'react-native-reanimated'

import { useRowTouch } from '@/components/layout/SideShell'

const takeTouch = () => true

// React Native gives a scroll view `flexGrow: 1`: inside a bubble sized by its content, in a thread that
// grows, the row would stretch the bubble to the thread's height (RER-476).
const fitContent = { flexGrow: 0 }

// A row that scrolls sideways inside a message. On iOS a scroll view stops scrolling while one of its
// ancestors holds the touch, and the bubble's tap that brings the time up (MessageTimeReveal) would
// hold it: the content takes the touch first, so the row scrolls and a swipe across it stays a swipe.
// In a chat whose conversations open on a drag from anywhere (SideShell `anywhere`), a drag that starts
// on the row scrolls the row alone (RER-1650).
export function HorizontalScroll({ children, ...props }: ScrollViewProps) {
    const rowTouch = useRowTouch()
    const row = (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} {...props} style={[fitContent, props.style]}>
            <View onStartShouldSetResponder={takeTouch}>{children}</View>
        </ScrollView>
    )
    return rowTouch ? <RaisesOnTouch value={rowTouch}>{row}</RaisesOnTouch> : row
}

// A gesture that never activates: it only tells the drag of the panel, on the UI thread, that the finger
// landed on the row.
export function RaisesOnTouch({ value, children }: { value: SharedValue<boolean>; children: ReactNode }) {
    const watch = useMemo(
        () =>
            Gesture.Manual().onTouchesDown(() => {
                value.set(true)
            }),
        [value]
    )
    return <GestureDetector gesture={watch}>{children}</GestureDetector>
}
