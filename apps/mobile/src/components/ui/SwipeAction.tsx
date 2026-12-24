import { useRef, type ReactNode } from 'react'
import { Pressable } from 'react-native'
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable'
import Animated, { useAnimatedStyle, type SharedValue } from 'react-native-reanimated'

import { AppText } from '@/components/ui/AppText'
import { Icon, type IconName } from '@/components/ui/Icon'
import * as Haptics from '@/lib/haptics'

const ACTION_WIDTH = 96

export type SwipeActionProps = { label: string; icon: IconName; color: string; onAction: () => void; children: ReactNode }

// A swipe to the left uncovers one action behind the row; swiped open, it runs and the row closes. An
// action that cannot be undone asks first in `onAction`: the swipe alone never does it. The row offers the
// same action to VoiceOver and TalkBack (`accessibilityActions`), so the action itself stays hidden from them.
export function SwipeAction({ label, icon, color, onAction, children }: SwipeActionProps) {
    const swipeable = useRef<SwipeableMethods>(null)

    const act = () => {
        Haptics.selectionAsync()
        swipeable.current?.close()
        onAction()
    }

    return (
        <ReanimatedSwipeable ref={swipeable} friction={2} rightThreshold={ACTION_WIDTH / 2} overshootRight={false} onSwipeableOpen={act} renderRightActions={progress => <RightAction progress={progress} label={label} icon={icon} color={color} onPress={() => swipeable.current?.close()} />}>
            {children}
        </ReanimatedSwipeable>
    )
}

// At rest the action stays hidden: under a row with rounded corners, its colour would show at them.
function RightAction({ progress, label, icon, color, onPress }: { progress: SharedValue<number>; label: string; icon: IconName; color: string; onPress: () => void }) {
    const shown = useAnimatedStyle(() => ({ opacity: progress.value > 0 ? 1 : 0 }))
    return (
        <Animated.View style={[{ width: ACTION_WIDTH }, shown]}>
            <Pressable onPress={onPress} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, backgroundColor: color }}>
                <Icon name={icon} size={18} bold color="#ffffff" />
                <AppText variant="caption" medium maxFontSizeMultiplier={1.2} style={{ color: '#ffffff' }}>
                    {label}
                </AppText>
            </Pressable>
        </Animated.View>
    )
}
