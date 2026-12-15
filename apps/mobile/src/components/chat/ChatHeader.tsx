import { Platform, Pressable, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { usePaneInsets, usePaneSize } from '@/components/layout/PaneSize'
import { AppText } from '@/components/ui/AppText'
import { CoworkerAvatar } from '@/components/ui/CoworkerAvatar'
import { EdgeFade } from '@/components/ui/EdgeFade'
import { GlassButton, GLASS_BUTTON_SIZE, useGlassStyle } from '@/components/ui/GlassButton'
import { GlassSurface } from '@/components/ui/GlassSurface'
import { Icon } from '@/components/ui/Icon'
import { CircleTrigger, MenuItem, MenuSection, NativeMenu } from '@/components/ui/NativeMenu'
import { Skeleton } from '@/components/ui/Skeleton'
import type { Coworker } from '@/types/coworker'
import { useTheme } from '@/theme/theme'
import { fonts, spacing } from '@/theme/tokens'

const PILL_HEIGHT = GLASS_BUTTON_SIZE
const AVATAR = 32
const AVATAR_INSET = (PILL_HEIGHT - AVATAR) / 2
export const CHAT_HEADER_HEIGHT = PILL_HEIGHT + spacing.sm
const PILL_MAX_WIDTH = 260
const BADGE = 20

// What the screen shows: the coworker's General, or one of its threads (`title` null on a new one,
// `loading` while the hub has not said yet what it is called).
export type HeaderConversation = { kind: 'general' } | { kind: 'thread'; title: string | null; loading?: boolean }

type ChatHeaderProps = {
    coworker: Coworker
    conversation: HeaderConversation
    running: boolean
    // Absent beside the sidebar of a wide window, where General is the root of its pane.
    onBack?: () => void
    onOpenDetails?: () => void
    // On General: opens the sheet of its threads; `waiting` counts those that wait on the person.
    threads?: { waiting: number; onOpen: () => void }
    // On a General that has a row: start it over.
    onResetGeneral?: () => void
    // On a thread the hub knows.
    onRenameSession?: () => void
    onArchiveSession?: () => void
    onDeleteSession?: () => void
    // `callable` shows the Call button; without `onCall` it stays off (the Chief of Staff before its machine).
    onCall?: () => void
    callable?: boolean
}

function ThreadsButton({ waiting, onOpen }: { waiting: number; onOpen: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.header')
    const count = waiting > 99 ? '99+' : String(waiting)
    return (
        <View>
            <GlassButton symbol="messages-square" label={waiting > 0 ? t('threadsWaiting', { count: waiting }) : t('threads')} onPress={onOpen} />
            {waiting > 0 && (
                <View pointerEvents="none" style={{ position: 'absolute', top: -2, right: -2, minWidth: BADGE, height: BADGE, paddingHorizontal: 4, borderRadius: BADGE / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.attention }}>
                    <AppText variant="caption" medium maxFontSizeMultiplier={1} style={{ color: '#ffffff', fontSize: count.length > 2 ? 8 : 11, lineHeight: 13, fontVariant: ['tabular-nums'] }}>
                        {count}
                    </AppText>
                </View>
            )}
        </View>
    )
}

export function ChatHeader({ coworker, conversation, running, onBack, onOpenDetails, threads, onResetGeneral, onRenameSession, onArchiveSession, onDeleteSession, onCall, callable = false }: ChatHeaderProps) {
    const theme = useTheme()
    const glass = useGlassStyle()
    const insets = useSafeAreaInsets()
    const pane = usePaneInsets({ clearWindowControls: true })
    const t = useTranslations('mobileChat.header')
    const tCall = useTranslations('mobileChat.call')
    const { width: paneWidth } = usePaneSize()
    const general = conversation.kind === 'general'
    // General's menu and the Call button sit beside its threads button: the side across holds as much room, so the pill stays centred.
    const generalMenu = general && !!threads && !!onResetGeneral
    const sideWidth = GLASS_BUTTON_SIZE + (generalMenu ? GLASS_BUTTON_SIZE + spacing.sm : 0) + (callable ? GLASS_BUTTON_SIZE + spacing.sm : 0)
    const pillWidth = Math.min(PILL_MAX_WIDTH, paneWidth - pane.left - pane.right - 2 * (spacing.lg + sideWidth + spacing.sm))
    const title = general ? t('general') : (conversation.title ?? t('newThread'))
    const loading = conversation.kind === 'thread' && conversation.loading
    const identityLabel = t('identityLabel', { name: coworker.name, title })
    const hasMenu = !general && Boolean(onRenameSession || onArchiveSession || onDeleteSession)
    // The coworker's face beside its name and the conversation, in one glass pill; a tap opens the coworker.
    const pill = (
        <GlassSurface isInteractive={Boolean(onOpenDetails)} colorScheme={theme.scheme} glassEffectStyle={glass} style={{ height: PILL_HEIGHT, maxWidth: pillWidth, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingLeft: AVATAR_INSET, paddingRight: spacing.lg, borderRadius: PILL_HEIGHT / 2, overflow: 'hidden' }}>
            <CoworkerAvatar coworker={{ ...coworker, status: running ? 'working' : coworker.status === 'working' ? 'idle' : coworker.status }} size={AVATAR} />
            <View testID="chat-header-titles" style={{ flexShrink: 1 }}>
                <AppText variant="caption" tone="muted" medium numberOfLines={1} maxFontSizeMultiplier={1.2}>
                    {coworker.name}
                </AppText>
                {loading ? (
                    <Skeleton style={{ width: 96, height: 12, marginVertical: 3 }} />
                ) : (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                        {general && <Icon name="messages-square-fill" size={12} color={theme.foreground} />}
                        <AppText numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flexShrink: 1, fontFamily: fonts.medium, fontSize: 14, lineHeight: 18, letterSpacing: -0.2, color: general || (conversation.kind === 'thread' && conversation.title) ? theme.foreground : theme.mutedForeground }}>
                            {title}
                        </AppText>
                    </View>
                )}
            </View>
        </GlassSurface>
    )

    return (
        <View pointerEvents="box-none" style={{ position: 'absolute', top: 0, left: 0, right: 0 }}>
            {/* Android's pill is opaque, not glass: what scrolls under it is hidden down to its bottom, then fades. */}
            <EdgeFade edge="top" height={insets.top + CHAT_HEADER_HEIGHT + 16} solid={Platform.OS === 'android' ? insets.top + spacing.xs + PILL_HEIGHT : undefined} />
            <View pointerEvents="box-none" style={{ paddingTop: insets.top + spacing.xs, paddingLeft: spacing.lg + pane.left, paddingRight: spacing.lg + pane.right, flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <View style={{ width: sideWidth, alignItems: 'flex-start' }}>{onBack && <GlassButton symbol="chevron-left" label={t('back')} onPress={onBack} />}</View>
                <View pointerEvents="box-none" style={{ flex: 1, alignItems: 'center' }}>
                    {onOpenDetails ? (
                        <Pressable onPress={onOpenDetails} accessibilityRole="button" accessibilityLabel={identityLabel} accessibilityHint={t('coworkerDetails')}>
                            {pill}
                        </Pressable>
                    ) : (
                        <View accessible accessibilityLabel={identityLabel}>
                            {pill}
                        </View>
                    )}
                </View>
                {callable && (
                    <View style={{ opacity: onCall ? 1 : 0.4 }}>
                        <GlassButton symbol="phone" label={onCall ? tCall('call') : tCall('noMachine')} onPress={onCall ?? (() => {})} disabled={!onCall} />
                    </View>
                )}
                {general && threads ? (
                    <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                        {generalMenu && (
                            <NativeMenu glass="circle" label={t('generalActions')} trigger={<CircleTrigger symbol="ellipsis" />}>
                                <MenuSection>
                                    <MenuItem label={t('resetGeneral')} icon="refresh-cw" onPress={onResetGeneral} />
                                </MenuSection>
                            </NativeMenu>
                        )}
                        <ThreadsButton waiting={threads.waiting} onOpen={threads.onOpen} />
                    </View>
                ) : hasMenu ? (
                    <NativeMenu glass="circle" label={t('threadActions')} trigger={<CircleTrigger symbol="ellipsis" />}>
                        {(onRenameSession || onArchiveSession) && (
                            <MenuSection>
                                {onRenameSession && <MenuItem label={t('rename')} icon="pencil" onPress={onRenameSession} />}
                                {onArchiveSession && <MenuItem label={t('archiveConversation')} icon="archive" onPress={onArchiveSession} />}
                            </MenuSection>
                        )}
                        {onDeleteSession && (
                            <MenuSection>
                                <MenuItem label={t('deleteConversation')} icon="trash" destructive onPress={onDeleteSession} />
                            </MenuSection>
                        )}
                    </NativeMenu>
                ) : (
                    <View style={{ width: GLASS_BUTTON_SIZE }} />
                )}
            </View>
        </View>
    )
}
