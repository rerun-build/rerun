import { useRef, type ComponentRef, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'

import { AppText } from '@/components/ui/AppText'
import * as Haptics from '@/lib/haptics'
import { useTimeFormat } from '@/lib/time'
import { MOTION } from '@/theme/motion'
import { spacing } from '@/theme/tokens'

import type { MessageRect } from './reactions/MessagePressOverlay'

// `onLongPress` opens what can be done with the message, over where it sits on screen; without it a long
// press does nothing.
export type MessageStamp = { createdAt: string; shown: boolean; onToggle: () => void; onLongPress?: (rect: MessageRect) => void }

const HOLD_MS = 500

const ignoreLongPress = () => {}

/**
 * Messenger's tap on a bubble: when it was sent comes up just under it, a second tap puts it away. Held
 * down, it says where it is, for its reactions and menu to open over it.
 */
export function MessageTimeReveal({ stamp, side, children }: { stamp?: MessageStamp; side: 'left' | 'right'; children: ReactNode }) {
    const times = useTimeFormat()
    const frame = useRef<ComponentRef<typeof View>>(null)
    if (!stamp) return children
    const { onLongPress } = stamp
    return (
        <Pressable
            onPress={() => {
                Haptics.selectionAsync()
                stamp.onToggle()
            }}
            // Letting go of a long press must not bring the time up as well.
            delayLongPress={HOLD_MS}
            onLongPress={onLongPress ? () => frame.current?.measureInWindow((x, y, width, height) => onLongPress({ x, y, width, height })) : ignoreLongPress}
            // The links, photos and buttons inside stay their own elements for VoiceOver.
            accessible={false}
            style={{ alignItems: side === 'right' ? 'flex-end' : 'stretch' }}
        >
            <View ref={frame} collapsable={false} style={{ alignItems: side === 'right' ? 'flex-end' : 'stretch' }}>
                {children}
            </View>
            {stamp.shown && (
                <Animated.View entering={FadeIn.duration(MOTION.fast)} exiting={FadeOut.duration(MOTION.fast)}>
                    <AppText variant="caption" tone="muted" style={{ marginTop: spacing.xs, textAlign: side === 'right' ? 'right' : 'left' }}>
                        {times.stamp(stamp.createdAt)}
                    </AppText>
                </Animated.View>
            )}
        </Pressable>
    )
}
