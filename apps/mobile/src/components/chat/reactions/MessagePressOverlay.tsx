import type { ReactionChip } from '@rerun/contracts'
import { BlurView } from 'expo-blur'
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native'
import Animated, { ZoomIn } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { GlassSurface } from '@/components/ui/GlassSurface'
import { RIGHT_TO_LEFT } from '@/lib/reading-direction'
import { MOTION } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { brand, radius, spacing, withAlpha } from '@/theme/tokens'

import { Markdown } from '../Markdown'
import { BUBBLE_PADDING_X, BUBBLE_PADDING_Y, BUBBLE_RADIUS } from '../Messages'
import { ACTION_ROW_HEIGHT, MessageActionList } from './MessageActionList'
import { REACTION_BAR_HEIGHT, ReactionBar } from './ReactionBar'
import type { MessageAction } from './reactions'

const MENU_WIDTH = 250
const GAP = spacing.sm

// Where the message held down sits on screen, as `measureInWindow` gives it: from the left of the screen
// even right to left, where React Native counts `left` from the right.
export type MessageRect = { x: number; y: number; width: number; height: number }

type MessagePressOverlayProps = {
    rect: MessageRect
    side: 'left' | 'right'
    // What the message says, drawn again above the blur in its bubble.
    text: string
    reactions: readonly ReactionChip[]
    actions: readonly MessageAction[]
    // Absent once the machine refused a reaction: no bar above the message.
    onReact?: (emoji: string) => void
    onMore: () => void
    onAction: (action: MessageAction) => void
    onClose: () => void
}

// The screen blurs behind a message held down; the message stays where it was, moved only as far as it
// must for the reactions above it and the menu under it to fit. A message taller than the room left
// scrolls inside its bubble.
export function MessagePressOverlay({ rect, side, text, reactions, actions, onReact, onMore, onAction, onClose }: MessagePressOverlayProps) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const { width: screenWidth, height: screenHeight } = useWindowDimensions()
    const t = useTranslations('mobileChat.reactions')
    const menuHeight = actions.length * ACTION_ROW_HEIGHT + (actions.includes('delete') ? spacing.sm + 1 : 0) + spacing.sm * 2
    const above = onReact ? REACTION_BAR_HEIGHT + GAP : 0
    const below = GAP + menuHeight
    const roomTop = insets.top + spacing.md + above
    const roomBottom = screenHeight - insets.bottom - spacing.md - below
    const height = Math.max(BUBBLE_RADIUS * 2, Math.min(rect.height, roomBottom - roomTop))
    const top = Math.min(Math.max(rect.y, roomTop), roomBottom - height)
    const edge = side === 'right' ? { right: spacing.lg } : { left: spacing.lg }
    const mine = side === 'right'

    return (
        // The modal fades itself in: a layout animation inside a modal can stop halfway on Android.
        <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
            <View style={StyleSheet.absoluteFill}>
                <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={t('close')} style={StyleSheet.absoluteFill}>
                    {/* Android has no blur here: the conversation is veiled instead, so its words never show through. */}
                    {Platform.OS === 'ios' && <BlurView intensity={18} tint={theme.scheme === 'dark' ? 'dark' : 'default'} style={StyleSheet.absoluteFill} />}
                    <View style={[StyleSheet.absoluteFill, { backgroundColor: Platform.OS === 'ios' ? (theme.scheme === 'dark' ? 'rgba(0,0,0,0.45)' : 'rgba(0,0,0,0.2)') : withAlpha(theme.background, 0.94) }]} />
                </Pressable>
                {onReact && (
                    <Animated.View entering={Platform.OS === 'ios' ? ZoomIn.duration(MOTION.base) : undefined} style={[{ position: 'absolute', top: top - above }, edge]}>
                        <ReactionBar reactions={reactions} width={screenWidth - spacing.lg * 2} onReact={onReact} onMore={onMore} />
                    </Animated.View>
                )}
                <View style={{ position: 'absolute', top, left: RIGHT_TO_LEFT ? screenWidth - rect.x - rect.width : rect.x, width: rect.width, height, alignItems: mine ? 'flex-end' : 'flex-start' }}>
                    <View style={{ maxHeight: height, borderRadius: BUBBLE_RADIUS, borderBottomRightRadius: mine ? 6 : BUBBLE_RADIUS, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: mine ? brand.base : theme.muted }}>
                        <ScrollView bounces={false} style={{ flexGrow: 0 }} contentContainerStyle={{ paddingHorizontal: BUBBLE_PADDING_X, paddingVertical: BUBBLE_PADDING_Y }}>
                            <Markdown text={text} surface={mine ? 'brand' : 'bubble'} owner={null} />
                        </ScrollView>
                    </View>
                </View>
                <Animated.View entering={Platform.OS === 'ios' ? ZoomIn.duration(MOTION.base) : undefined} style={[{ position: 'absolute', top: top + height + GAP, width: MENU_WIDTH }, edge]}>
                    {theme.scheme === 'dark' ? (
                        // Over the dark blur the glass draws no surface of its own: the menu is a grey card.
                        <View style={{ borderRadius: radius.xl, borderCurve: 'continuous', paddingVertical: spacing.sm, overflow: 'hidden', backgroundColor: theme.secondary, borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border }}>
                            <MessageActionList actions={actions} onAction={onAction} />
                        </View>
                    ) : (
                        <GlassSurface colorScheme={theme.scheme} glassEffectStyle="regular" style={{ borderRadius: radius.xl, paddingVertical: spacing.sm, overflow: 'hidden' }}>
                            <MessageActionList actions={actions} onAction={onAction} />
                        </GlassSurface>
                    )}
                </Animated.View>
            </View>
        </Modal>
    )
}
