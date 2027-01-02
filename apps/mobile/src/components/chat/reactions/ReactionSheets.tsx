import { COWORKER_REACTION_ID, type MessageReaction } from '@rerun/contracts'
import { useRef, useState, type ReactNode } from 'react'
import { Modal, Pressable, ScrollView, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { EmojiGlyph, EmojiPicker } from '@/components/coworker/EmojiPicker'
import { AppText } from '@/components/ui/AppText'
import { CoworkerFace } from '@/components/ui/CoworkerFace'
import { GlassButton } from '@/components/ui/GlassButton'
import { useMemberProfiles } from '@/data/useMemberProfiles'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing } from '@/theme/tokens'
import type { Coworker } from '@/types/coworker'

import { AuthorAvatar } from '../AuthorAvatar'

const PICKER_COLUMNS = 8
const RECENT_KEPT = 16
// The picker draws its next page once the sheet comes this close to its end.
const NEAR_END = 400

// The emojis picked from the sheet lately, first the last one, while the app stays open.
const recent: string[] = []

function Sheet({ title, onClose, children, onScroll }: { title: string; onClose: () => void; children: ReactNode; onScroll?: (event: NativeSyntheticEvent<NativeScrollEvent>) => void }) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const tc = useTranslations('mobileCommon.actions')
    return (
        <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
            <View style={{ flex: 1, backgroundColor: theme.background }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingTop: spacing.lg, paddingBottom: spacing.md }}>
                    <AppText variant="headline" numberOfLines={1} style={{ flex: 1 }}>
                        {title}
                    </AppText>
                    <GlassButton symbol="x" label={tc('close')} onPress={onClose} />
                </View>
                <ScrollView keyboardShouldPersistTaps="handled" onScroll={onScroll} scrollEventThrottle={200} contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: insets.bottom + spacing.xl, gap: spacing.md }}>
                    {children}
                </ScrollView>
            </View>
        </Modal>
    )
}

// `+` of the reaction bar: every emoji, with a search, those picked lately first.
export function EmojiReactionSheet({ onPick, onClose }: { onPick: (emoji: string) => void; onClose: () => void }) {
    const t = useTranslations('mobileChat.reactions')
    const [more, setMore] = useState(0)
    const pagedAt = useRef(0)
    const pick = (emoji: string) => {
        recent.splice(0, recent.length, emoji, ...recent.filter(kept => kept !== emoji).slice(0, RECENT_KEPT - 1))
        onPick(emoji)
    }
    const onScroll = ({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }: NativeSyntheticEvent<NativeScrollEvent>) => {
        if (contentOffset.y + layoutMeasurement.height < contentSize.height - NEAR_END || pagedAt.current === contentSize.height) return
        pagedAt.current = contentSize.height
        setMore(current => current + 1)
    }
    const recentItems = recent.map(emoji => ({ key: `recent-${emoji}`, label: emoji, selected: false, onPress: () => pick(emoji), content: (size: number) => <EmojiGlyph emoji={emoji} size={size} /> }))
    return (
        <Sheet title={t('react')} onClose={onClose} onScroll={onScroll}>
            <EmojiPicker selected={null} onPick={pick} more={more} columns={PICKER_COLUMNS} leading={{ title: t('recent'), items: recentItems }} />
        </Sheet>
    )
}

// Who reacted to a message, all of them or by emoji: the members, and the coworker of the conversation.
export function ReactionsSheet({ reactions, coworker, onClose }: { reactions: readonly MessageReaction[]; coworker: Coworker; onClose: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.reactions')
    const [shown, setShown] = useState<string | null>(null)
    const profileOf = useMemberProfiles([...new Set(reactions.flatMap(reaction => reaction.memberIds).filter(id => id !== COWORKER_REACTION_ID))])
    const rows = reactions.filter(reaction => shown === null || reaction.emoji === shown).flatMap(reaction => reaction.memberIds.map(memberId => ({ memberId, emoji: reaction.emoji })))
    const total = reactions.reduce((sum, reaction) => sum + reaction.memberIds.length, 0)
    const tab = (key: string | null, label: ReactNode, count: number) => {
        const active = shown === key
        return (
            <Pressable key={key ?? 'all'} onPress={() => setShown(key)} accessibilityRole="tab" accessibilityState={{ selected: active }} style={{ height: 34, paddingHorizontal: spacing.md, borderRadius: radius.pill, flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderWidth: 1, borderColor: active ? theme.foreground : theme.border }}>
                {typeof label === 'string' ? <Text style={{ fontSize: 16 }}>{label}</Text> : label}
                <AppText variant="footnote" medium tone={active ? undefined : 'muted'} style={{ fontVariant: ['tabular-nums'] }}>
                    {count}
                </AppText>
            </Pressable>
        )
    }
    return (
        <Sheet title={t('title')} onClose={onClose}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm }}>
                {tab(
                    null,
                    <AppText variant="footnote" medium>
                        {t('all')}
                    </AppText>,
                    total
                )}
                {reactions.map(reaction => tab(reaction.emoji, reaction.emoji, reaction.memberIds.length))}
            </ScrollView>
            <View>
                {rows.map(({ memberId, emoji }) => {
                    const byCoworker = memberId === COWORKER_REACTION_ID
                    const profile = byCoworker ? null : profileOf(memberId)
                    return (
                        <View key={`${memberId}-${emoji}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 52 }}>
                            {byCoworker ? <CoworkerFace coworker={coworker} size={32} animated={false} /> : profile ? <AuthorAvatar author={profile} size={32} /> : <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: theme.muted }} />}
                            <AppText numberOfLines={1} style={{ flex: 1, fontFamily: fonts.regular, fontSize: 17 }}>
                                {byCoworker ? coworker.name : (profile?.name ?? '')}
                            </AppText>
                            <Text style={{ fontSize: 20 }}>{emoji}</Text>
                        </View>
                    )
                })}
            </View>
        </Sheet>
    )
}

// Select of a message's menu: its words, to select any part of them.
export function SelectTextSheet({ text, onClose }: { text: string; onClose: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.messageActions')
    return (
        <Sheet title={t('select')} onClose={onClose}>
            <Text selectable style={{ fontFamily: fonts.regular, fontSize: 17, lineHeight: 24, color: theme.foreground }}>
                {text}
            </Text>
        </Sheet>
    )
}
