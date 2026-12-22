import { router } from 'expo-router'
import { useState } from 'react'
import { ScrollView, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { HomeSkeleton } from '@/components/home/HomeSkeleton'
import { ChiefOfStaffCard } from '@/components/inbox/ChiefOfStaffCard'
import { recapRowOf, settledKeyOf, waitingRows, type InboxRowItem } from '@/components/inbox/inbox'
import { InboxRow } from '@/components/inbox/InboxRow'
import { AppText } from '@/components/ui/AppText'
import { GlassButton } from '@/components/ui/GlassButton'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { PillButton } from '@/components/ui/PillButton'
import { useInbox } from '@/data/InboxProvider'
import { FADE_IN, FADE_OUT, layoutTransition as layout } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

// The web's « Needs you »: the Chief of Staff's card pinned on top, then one list of what blocks on the
// person, newest first, answered on the row when there is a decision to make.
export function InboxSheet() {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const inbox = useInbox()
    const t = useTranslations('mobileHome.inbox')
    // Rows answered from here leave at once, before the inbox is read again without them.
    const [settled, setSettled] = useState<ReadonlySet<string>>(new Set())
    // A row being answered stays as it was until its receipt has been read: the answer starts a run, and
    // the read that follows drops the row before its receipt could show.
    const [held, setHeld] = useState<ReadonlyMap<string, InboxRowItem>>(new Map())
    const rows = inbox.state === 'ready' ? waitingRows([...inbox.items.filter(item => !held.has(item.id)), ...held.values()]).filter(item => !settled.has(settledKeyOf(item))) : []
    const recap = inbox.state === 'ready' ? recapRowOf(inbox.items.filter(item => !settled.has(settledKeyOf(item)))) : null

    // A mention is read once opened, on the message it was made in, as on the web; a request stays until it is answered.
    const open = (item: InboxRowItem) => {
        if (item.status === 'mentioned') inbox.markRead([item])
        router.back()
        const message = item.status === 'mentioned' ? item.mention.messageId : null
        router.push({ pathname: '/chat/[id]', params: { id: item.sessionId, to: item.agentId, ...(message && { message }) } })
    }

    // Read once opened: the Chief of Staff's conversation does not clear a heads-up on its own.
    const openRecap = (item: InboxRowItem) => {
        setSettled(current => new Set(current).add(settledKeyOf(item)))
        inbox.markRead([item])
        router.back()
        router.push({ pathname: '/chat/[id]', params: { id: item.sessionId } })
    }

    const hold = (item: InboxRowItem, keep: boolean) =>
        setHeld(current => {
            const next = new Map(current)
            if (keep) next.set(item.id, item)
            else next.delete(item.id)
            return next
        })

    const settle = (item: InboxRowItem) => {
        setSettled(current => new Set(current).add(settledKeyOf(item)))
        hold(item, false)
        inbox.reload()
    }

    // A form sheet lays out its scroll view itself: the header lives inside it, or the list covers it.
    return (
        <ScrollView style={{ backgroundColor: theme.background }} contentContainerStyle={{ paddingTop: spacing.xl, paddingBottom: insets.bottom + spacing.xl }}>
            <View collapsable={false} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, marginBottom: spacing.md }}>
                <GlassButton symbol="x" label={t('close')} onPress={() => router.back()} />
                <AppText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flex: 1, textAlign: 'center' }}>
                    {t('title')}
                </AppText>
                <GlassButton symbol="settings" label={t('settings')} onPress={() => router.push('/settings/notifications')} />
            </View>

            {inbox.state === 'loading' && <HomeSkeleton rows={4} />}

            {inbox.state === 'error' && (
                <View style={{ alignItems: 'flex-start', gap: spacing.md, paddingHorizontal: spacing.xl, paddingTop: spacing.lg }}>
                    <AppText variant="callout" tone="muted">
                        {t('loadFailed')}
                    </AppText>
                    <PillButton label={t('retry')} variant="secondary" onPress={inbox.reload} />
                </View>
            )}

            {recap && <ChiefOfStaffCard key={recap.id} recap={recap} onOpen={openRecap} />}

            {inbox.state === 'ready' && rows.length === 0 && !recap && (
                <Animated.View entering={FADE_IN} style={{ alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingTop: spacing.xxl }}>
                    <GlassStatus size="lg" animated />
                    <AppText variant="headline">{t('settled')}</AppText>
                </Animated.View>
            )}

            {rows.map(item => (
                <Animated.View key={item.id} layout={layout} exiting={FADE_OUT}>
                    <InboxRow item={item} onOpen={open} onHold={hold} onSettled={settle} />
                </Animated.View>
            ))}
        </ScrollView>
    )
}
