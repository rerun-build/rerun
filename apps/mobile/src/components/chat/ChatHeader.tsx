import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { usePaneInsets, usePaneSize } from '@/components/layout/PaneSize'
import { useOptionalSide } from '@/components/layout/SideShell'
import { AppText } from '@/components/ui/AppText'
import { CoworkerFace } from '@/components/ui/CoworkerFace'
import { EdgeFade } from '@/components/ui/EdgeFade'
import { GlassButton, GLASS_BUTTON_SIZE, GlassShown, useGlassStyle } from '@/components/ui/GlassButton'
import { GlassSurface } from '@/components/ui/GlassSurface'
import { Icon } from '@/components/ui/Icon'
import { useHeaderFace } from '@/lib/chat-look'
import type { Coworker } from '@/types/coworker'
import { EASE_OUT, MOTION } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { fonts, spacing } from '@/theme/tokens'

const PILL_HEIGHT = GLASS_BUTTON_SIZE
const AVATAR = 32
// Room left of the face: centred in the capsule's height, a square face looked glued to its edge.
const FACE_INSET = spacing.md
export const FOLDED_HEADER_HEIGHT = PILL_HEIGHT + spacing.sm
const BADGE = 20

// The face of the unfolded header: a disc holding the coworker (glass, or none, and its size chosen on the
// Appearance page), its name in a pill that overlaps it.
const NAME_PILL = 38
const NAME_OVERLAP = 10
export const HEADER_FADE = spacing.sm

// What the top of a conversation keeps clear under the safe area, for the unfolded header.
export function useChatHeaderHeight(): number {
    return spacing.xs + useHeaderFace().disc - NAME_OVERLAP + NAME_PILL
}

// What the screen shows: the coworker's General, or one of its conversations (`title` null on a new one,
// `loading` while the hub has not said yet what it is called).
export type HeaderConversation = { kind: 'general' } | { kind: 'thread'; title: string | null; loading?: boolean }

type ChatHeaderProps = {
    coworker: Coworker
    conversation: HeaderConversation
    running: boolean
    // Absent beside the sidebar of a wide window, where General is the root of its pane.
    onBack?: () => void
    onOpenDetails?: () => void
    // The Conversations button, always last; `waiting` counts those that wait on the person. Without
    // `onOpen` it pulls in the Conversations panel the screen sits on.
    threads?: { waiting: number; onOpen?: () => void }
    // Folded: the big face shrinks into the capsule beside the buttons. Unfolded by default.
    folded?: boolean
    // `callable` shows the Call button; without `onCall` it stays off (the Chief of Staff before its machine).
    onCall?: () => void
    callable?: boolean
}

function useFoldProgress(folded: boolean) {
    const progress = useSharedValue(folded ? 1 : 0)
    useEffect(() => {
        progress.set(withTiming(folded ? 1 : 0, { duration: MOTION.base, easing: EASE_OUT }))
    }, [folded, progress])
    return progress
}

// The coworker's face and name, as big as the unfolded header shows them.
function ChatHeaderFace({ coworker, running, waiting = false, onPress }: { coworker: Coworker; running: boolean; waiting?: boolean; onPress?: () => void }) {
    const theme = useTheme()
    const glass = useGlassStyle()
    const t = useTranslations('mobileChat.header')
    const face = useHeaderFace()
    const status = running ? 'working' : coworker.status === 'working' ? 'idle' : coworker.status
    const disc = { width: face.disc, height: face.disc, borderRadius: face.disc / 2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' } as const
    const avatar = <CoworkerFace coworker={{ ...coworker, status }} size={face.buddy} />
    const body = (
        <View style={{ alignItems: 'center' }}>
            <View>
                {face.backdrop === 'system' ? (
                    <GlassSurface colorScheme={theme.scheme} glassEffectStyle={glass} style={disc}>
                        {avatar}
                    </GlassSurface>
                ) : (
                    <View testID="chat-header-face-bare" style={disc}>
                        {avatar}
                    </View>
                )}
                {waiting && <View accessibilityLabel={t('waitingOnYou')} style={{ position: 'absolute', top: 4, end: 4, width: 14, height: 14, borderRadius: 7, borderWidth: 2, borderColor: theme.background, backgroundColor: theme.brandText }} />}
            </View>
            <GlassSurface colorScheme={theme.scheme} glassEffectStyle={glass} style={{ marginTop: -NAME_OVERLAP, height: NAME_PILL, maxWidth: 240, paddingHorizontal: spacing.lg, borderRadius: NAME_PILL / 2, justifyContent: 'center', overflow: 'hidden' }}>
                <AppText numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22, letterSpacing: -0.3, color: theme.foreground }}>
                    {coworker.name}
                </AppText>
            </GlassSurface>
        </View>
    )
    if (!onPress) return body
    return (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={coworker.name} accessibilityHint={t('coworkerDetails')}>
            {body}
        </Pressable>
    )
}

// Call and Conversations in one glass capsule; Conversations alone is a round button.
function ConversationsButtons({ conversations, call }: { conversations?: { waiting: number; onOpen: () => void }; call?: { onPress?: () => void } }) {
    const theme = useTheme()
    const glass = useGlassStyle()
    const t = useTranslations('mobileChat.header')
    const tCall = useTranslations('mobileChat.call')
    const waiting = conversations?.waiting ?? 0
    const count = waiting > 99 ? '99+' : String(waiting)
    const slot = (key: string, symbol: 'phone' | 'messages-square', label: string, onPress: (() => void) | undefined) => (
        <Pressable key={key} onPress={onPress} disabled={!onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => ({ width: GLASS_BUTTON_SIZE, height: GLASS_BUTTON_SIZE, alignItems: 'center', justifyContent: 'center', opacity: !onPress ? 0.4 : pressed ? 0.5 : 1 })}>
            <Icon name={symbol} size={20} color={theme.foreground} />
        </Pressable>
    )
    if (!call && conversations) {
        return (
            <View>
                <GlassButton symbol="messages-square" label={waiting > 0 ? t('conversationsWaiting', { count: waiting }) : t('conversations')} onPress={conversations.onOpen} />
                {waiting > 0 && <Badge count={count} />}
            </View>
        )
    }
    return (
        <View>
            <GlassSurface isInteractive colorScheme={theme.scheme} glassEffectStyle={glass} style={{ height: GLASS_BUTTON_SIZE, flexDirection: 'row', borderRadius: GLASS_BUTTON_SIZE / 2, overflow: 'hidden' }}>
                {call && slot('call', 'phone', call.onPress ? tCall('call') : tCall('noMachine'), call.onPress)}
                {conversations && slot('conversations', 'messages-square', waiting > 0 ? t('conversationsWaiting', { count: waiting }) : t('conversations'), conversations.onOpen)}
            </GlassSurface>
            {waiting > 0 && <Badge count={count} />}
        </View>
    )
}

function Badge({ count }: { count: string }) {
    const theme = useTheme()
    return (
        <View pointerEvents="none" style={{ position: 'absolute', top: -2, end: -2, minWidth: BADGE, height: BADGE, paddingHorizontal: 4, borderRadius: BADGE / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.brandText }}>
            <AppText variant="caption" medium maxFontSizeMultiplier={1} style={{ color: theme.scheme === 'dark' ? '#16112e' : '#ffffff', fontSize: count.length > 2 ? 8 : 11, lineHeight: 13, fontVariant: ['tabular-nums'] }}>
                {count}
            </AppText>
        </View>
    )
}

export function ChatHeader({ coworker, conversation, running, onBack, onOpenDetails, threads, folded = false, onCall, callable = false }: ChatHeaderProps) {
    const side = useOptionalSide()
    const openConversations = threads?.onOpen ?? side?.show
    const conversations = threads && openConversations ? { waiting: threads.waiting, onOpen: openConversations } : undefined
    const theme = useTheme()
    const glass = useGlassStyle()
    const insets = useSafeAreaInsets()
    const pane = usePaneInsets({ clearWindowControls: true })
    const { width: paneWidth } = usePaneSize()
    const t = useTranslations('mobileChat.header')
    // The capsule has the room between Back and the buttons: a width in points, which Android lays out
    // where a percentage of an animated view leaves the name no room.
    const capsuleWidth = paneWidth - pane.left - pane.right - 2 * spacing.lg - GLASS_BUTTON_SIZE * (callable ? 3 : 2) - spacing.sm * 2
    // Back is narrower than the buttons on the right: this evens it out, so the capsule sits under the
    // face it folds from, and gives way to a long name.
    const evenOut = GLASS_BUTTON_SIZE * (Math.max(1, Number(callable) + Number(Boolean(conversations))) - 1)
    const general = conversation.kind === 'general'
    const title = general ? t('general') : (conversation.title ?? t('newThread'))
    const identityLabel = t('identityLabel', { name: coworker.name, title })
    const progress = useFoldProgress(folded)
    // Glass does not draw under a faded parent: each layer switches it off while it is the hidden one. The
    // capsule keeps it through its fade out.
    const [shownFolded, setShownFolded] = useState(folded)
    const [fadingOut, setFadingOut] = useState(false)
    if (shownFolded !== folded) {
        setShownFolded(folded)
        setFadingOut(!folded)
    }
    useEffect(() => {
        if (!fadingOut) return
        const timer = setTimeout(() => setFadingOut(false), MOTION.base)
        return () => clearTimeout(timer)
    }, [fadingOut])
    const capsuleShown = folded || fadingOut
    const status = running ? 'working' : coworker.status === 'working' ? 'idle' : coworker.status
    const waiting = (conversations?.waiting ?? 0) > 0

    const faceStyle = useAnimatedStyle(() => ({ opacity: 1 - progress.get(), transform: [{ translateY: -14 * progress.get() }, { scale: 1 - 0.45 * progress.get() }] }))
    const capsuleStyle = useAnimatedStyle(() => ({ opacity: progress.get(), transform: [{ translateY: 10 * (1 - progress.get()) }, { scale: 0.94 + 0.06 * progress.get() }] }))
    const unfoldedHeight = useChatHeaderHeight()
    // The band slides instead of changing height: react-native-svg keeps a gradient at the size it first drew.
    const bandStyle = useAnimatedStyle(() => ({ transform: [{ translateY: (spacing.xs + PILL_HEIGHT - unfoldedHeight) * progress.get() }] }))

    const capsule = (
        <GlassSurface isInteractive={Boolean(onOpenDetails)} colorScheme={theme.scheme} glassEffectStyle={glass} style={{ height: PILL_HEIGHT, maxWidth: capsuleWidth, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingStart: FACE_INSET, paddingEnd: spacing.lg, borderRadius: PILL_HEIGHT / 2, overflow: 'hidden' }}>
            <CoworkerFace coworker={{ ...coworker, status }} size={AVATAR} />
            <AppText numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flexShrink: 1, fontFamily: fonts.semibold, fontSize: 16, lineHeight: 20, letterSpacing: -0.2, color: theme.foreground }}>
                {coworker.name}
            </AppText>
            {waiting && <View accessibilityLabel={t('waitingOnYou')} style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: theme.brandText }} />}
        </GlassSurface>
    )

    return (
        <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0 }}>
            <Animated.View testID="chat-header-band" pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + unfoldedHeight, backgroundColor: theme.background }, bandStyle]}>
                <View style={{ position: 'absolute', top: '100%', left: 0, right: 0, height: HEADER_FADE }}>
                    <EdgeFade edge="top" height={HEADER_FADE} />
                </View>
            </Animated.View>
            <View pointerEvents="box-none" style={{ paddingTop: insets.top + spacing.xs, paddingLeft: spacing.lg + pane.left, paddingRight: spacing.lg + pane.right, flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm }}>
                <View style={{ width: GLASS_BUTTON_SIZE }}>{onBack && <GlassButton symbol="chevron-left" label={t('back')} onPress={onBack} />}</View>
                <View pointerEvents="box-none" style={{ flex: 1, height: PILL_HEIGHT, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
                    <View style={{ width: evenOut, flexShrink: 1 }} />
                    <Animated.View pointerEvents={folded ? 'auto' : 'none'} style={capsuleStyle}>
                        <GlassShown value={capsuleShown}>
                            <Pressable onPress={onOpenDetails} disabled={!onOpenDetails} accessibilityRole={onOpenDetails ? 'button' : undefined} accessibilityLabel={identityLabel} accessibilityHint={onOpenDetails ? t('coworkerDetails') : undefined}>
                                {capsule}
                            </Pressable>
                        </GlassShown>
                    </Animated.View>
                </View>
                {callable || conversations ? (
                    <ConversationsButtons conversations={conversations} call={callable ? { onPress: onCall } : undefined} />
                ) : (
                    <View style={{ width: GLASS_BUTTON_SIZE }} />
                )}
            </View>
            <Animated.View pointerEvents={folded ? 'none' : 'box-none'} style={[{ position: 'absolute', top: insets.top + spacing.xs, left: 0, right: 0, alignItems: 'center' }, faceStyle]}>
                <GlassShown value={!folded}>
                    <ChatHeaderFace coworker={coworker} running={running} waiting={waiting} onPress={onOpenDetails} />
                </GlassShown>
            </Animated.View>
        </View>
    )
}
