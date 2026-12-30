import { agentKindOfEngineId, firstNameOf } from '@rerun/contracts'
import { Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AVATAR } from '@/components/home/CoworkerRow'
import { minutesSince } from '@/components/home/board'
import { AuthorAvatar } from '@/components/chat/AuthorAvatar'
import { moodOfInbox, type ConversationRowItem } from '@/components/inbox/inbox'
import { InboxRowDecision } from '@/components/inbox/InboxRowDecision'
import { AppText } from '@/components/ui/AppText'
import { CoworkerFace } from '@/components/ui/CoworkerFace'
import { SwipeAction } from '@/components/ui/SwipeAction'
import { useTimeAgo } from '@/lib/time'
import { useTheme } from '@/theme/theme'
import { brand, spacing } from '@/theme/tokens'

type InboxRowProps = {
    item: ConversationRowItem
    onOpen: (item: ConversationRowItem) => void
    /** While an answer is on its way or its receipt shows: the list keeps the row as it is. */
    onHold: (item: ConversationRowItem, held: boolean) => void
    /** Once its answer's receipt was read: the list folds the row away. */
    onSettled: (item: ConversationRowItem) => void
    /** Puts the row aside without an answer: a swipe to the left, or the screen reader's action. */
    onMarkRead: (item: ConversationRowItem) => void
}

// One row of « Needs you », as on the web: who, when, what it says, and the buttons that settle it when
// there is a decision to make. The whole row opens the conversation; its buttons answer without leaving the list.
export function InboxRow({ item, onOpen, onHold, onSettled, onMarkRead }: InboxRowProps) {
    const theme = useTheme()
    const timeAgo = useTimeAgo()
    const t = useTranslations('mobileHome.inbox')
    const minutes = minutesSince(item.updatedAt)
    const mention = item.status === 'mentioned' ? item.mention : null
    // A teammate's mention reads as theirs: who called you, then where and what they wrote.
    const headline = mention ? t('mention.title', { name: firstNameOf(mention.authorName) }) : (item.message ?? item.title)
    const detail = mention ? t('mention.detail', { agent: item.agentName, message: mention.message }) : item.message ? t('row.detail', { agent: item.agentName, title: item.title }) : t(`sentences.${item.status as Exclude<ConversationRowItem['status'], 'mentioned'>}`, { agent: item.agentName })

    // The answers sit beside the row's button, not inside it: VoiceOver reads a button as one element and
    // would never reach them. They line up under the text, past the face.
    return (
        <SwipeAction label={t('row.read')} icon="circle-check" color={brand.base} onAction={() => onMarkRead(item)}>
            <View style={{ backgroundColor: theme.background, paddingBottom: spacing.md }}>
                <Pressable onPress={() => onOpen(item)} accessibilityRole="button" accessibilityLabel={t('row.label', { headline, detail })} accessibilityHint={t('row.opensConversation')} accessibilityActions={[{ name: 'markRead', label: t('row.markRead') }]} onAccessibilityAction={event => event.nativeEvent.actionName === 'markRead' && onMarkRead(item)} style={({ pressed }) => ({ backgroundColor: pressed ? theme.muted : undefined })}>
                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.lg, paddingTop: spacing.md, paddingHorizontal: spacing.xl }}>
                        <View style={mention ? { alignSelf: 'center' } : { paddingTop: 2 }}>{mention ? <AuthorAvatar author={{ id: mention.id, name: mention.authorName, photo: mention.authorAvatarUrl ?? undefined }} size={AVATAR} /> : <CoworkerFace coworker={{ id: item.agentId, kind: agentKindOfEngineId(item.agentId), status: moodOfInbox(item.status) }} size={AVATAR} animated={false} />}</View>
                        <View style={{ flex: 1, gap: 2 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm }}>
                                <AppText variant="callout" medium numberOfLines={2} maxFontSizeMultiplier={1.4} style={{ flex: 1 }}>
                                    {headline}
                                </AppText>
                                {minutes !== null && (
                                    <AppText variant="footnote" tone="muted" maxFontSizeMultiplier={1.4}>
                                        {timeAgo(minutes)}
                                    </AppText>
                                )}
                            </View>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                                <AppText variant="footnote" tone="muted" numberOfLines={mention ? 2 : 1} maxFontSizeMultiplier={1.4} style={{ flex: 1 }}>
                                    {detail}
                                </AppText>
                                {item.count > 1 && (
                                    <AppText variant="footnote" tone="muted" maxFontSizeMultiplier={1.4} style={{ fontVariant: ['tabular-nums'] }}>
                                        {`×${item.count}`}
                                    </AppText>
                                )}
                            </View>
                        </View>
                    </View>
                </Pressable>
                <View style={{ paddingStart: spacing.xl + AVATAR + spacing.lg, paddingEnd: spacing.xl }}>
                    <InboxRowDecision item={item} onHold={onHold} onSettled={onSettled} />
                </View>
            </View>
        </SwipeAction>
    )
}
