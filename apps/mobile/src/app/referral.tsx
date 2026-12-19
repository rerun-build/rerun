import type { ReferralView } from '@rerun/contracts'
import { router } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { AgentBuddy } from '@/components/buddy/AgentBuddy'
import { Confetti } from '@/components/referral/Confetti'
import { MonthsTrack } from '@/components/referral/MonthsTrack'
import { justRevealed, readReferralScratchedAt, saveReferralScratchedAt } from '@/components/referral/scratch'
import { ScratchStrip } from '@/components/referral/ScratchStrip'
import { copyLink, shareByMail, shareByMessages, shareByWhatsApp, shareWithSystem, type SharePayload } from '@/components/share/share-actions'
import { ShareBar, type ShareTarget } from '@/components/share/ShareBar'
import { ShareToast, toastOf, type ToastSignal } from '@/components/share/ShareToast'
import { AppText } from '@/components/ui/AppText'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { Card, Separator, SectionTitle } from '@/components/ui/GroupedList'
import { Icon } from '@/components/ui/Icon'
import { SheetHeader } from '@/components/ui/SheetHeader'
import { Skeleton } from '@/components/ui/Skeleton'
import { useReferral } from '@/data/useReferral'
import * as Haptics from '@/lib/haptics'
import { hubAssetUrl } from '@/lib/hub-asset'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing, withAlpha } from '@/theme/tokens'

const STRIP_HEIGHT = 76
const STRIP_CORNER = radius.xl
const SHARE_ROW_HEIGHT = 108
const COPIED_MS = 1800
// The crew on top: four buddies of Rerun's colours, not the workspace's coworkers.
const CREW = [
    { id: 'referral-crew-1', look: { color: '#4fb800', eyes: 'happy' as const } },
    { id: 'referral-crew-2', look: { color: '#0f52ff', eyes: 'round' as const } },
    { id: 'referral-crew-3', look: { color: '#e935c1', eyes: 'wink' as const } },
    { id: 'referral-crew-4', look: { color: '#7a2cf5', eyes: 'pill' as const } },
]

// Refer a friend: a link to scratch, what each side gets, the friends it brought, and where to send it.
export default function ReferralSheet() {
    const t = useTranslations('mobileHome.referral')
    const ts = useTranslations('mobileHome.share')
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const { value: view, fresh, failed, reload, userId, workspaceId } = useReferral()
    const [revealed, setRevealed] = useState<boolean | null>(null)
    const [scratching, setScratching] = useState(false)
    const [burst, setBurst] = useState(0)
    const [toast, setToast] = useState<ToastSignal>(null)
    const [copied, setCopied] = useState(false)
    const revealedAt = useRef(0)

    useEffect(() => {
        if (!userId || workspaceId === null) return
        let live = true
        void readReferralScratchedAt(userId, workspaceId).then(at => live && setRevealed(at !== null))
        return () => {
            live = false
        }
    }, [userId, workspaceId])

    useEffect(() => {
        if (fresh && !view && !failed) router.back()
    }, [fresh, view, failed])

    const reveal = () => {
        if (revealed) return
        revealedAt.current = Date.now()
        setRevealed(true)
        setBurst(Date.now())
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        if (userId && workspaceId !== null) saveReferralScratchedAt(userId, workspaceId)
    }

    const copy = async (current: ReferralView) => {
        if (justRevealed(revealedAt.current)) return
        await copyLink(payloadOf(current))
        setToast(toastOf(ts('copied')))
        setCopied(true)
    }

    useEffect(() => {
        if (!copied) return
        const timer = setTimeout(() => setCopied(false), COPIED_MS)
        return () => clearTimeout(timer)
    }, [copied])

    const payloadOf = (current: ReferralView): SharePayload => ({ text: t('shareMessage', { link: current.link }), url: current.link, subject: t('title') })
    const send = (action: (payload: SharePayload) => Promise<void>) => {
        if (!view) return
        reveal()
        void action(payloadOf(view))
    }
    const targets: ShareTarget[] = [
        { id: 'more', label: ts('more'), icon: 'share', onPress: () => send(shareWithSystem) },
        { id: 'messages', label: ts('messages'), icon: 'message-circle', onPress: () => send(shareByMessages) },
        { id: 'whatsapp', label: ts('whatsapp'), logo: { uri: hubAssetUrl('/services/whatsapp.svg') ?? undefined }, onPress: () => send(shareByWhatsApp) },
        { id: 'mail', label: ts('mail'), icon: 'mail', onPress: () => send(shareByMail) },
        {
            id: 'copy',
            label: ts('copy'),
            icon: 'link',
            onPress: () => {
                if (!view) return
                reveal()
                revealedAt.current = 0
                void copy(view)
            },
        },
    ]

    // Kept as a view of its own: flattened, its scroll view would be taken for the sheet's own and
    // sized over the share row by react-native-screens.
    return (
        <View collapsable={false} style={{ flex: 1, backgroundColor: theme.background }}>
            <ScrollView scrollEnabled={!scratching} contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: spacing.xl }}>
                <SheetHeader title={t('title')} onClose={() => router.back()} />
                <Crew />
                <View style={{ marginTop: spacing.lg }}>
                    {view && revealed !== null ? (
                        <>
                            <ScratchStrip label={t('scratch')} revealLabel={t('reveal')} height={STRIP_HEIGHT} corner={STRIP_CORNER} revealed={revealed} onReveal={reveal} onScratching={setScratching}>
                                <LinkStrip view={view} copied={copied} onCopy={() => void copy(view)} />
                            </ScratchStrip>
                            <Confetti burst={burst} />
                        </>
                    ) : failed && !view ? null : (
                        <Skeleton style={{ height: STRIP_HEIGHT, borderRadius: STRIP_CORNER }} />
                    )}
                </View>
                {view && (
                    <AppText variant="body" tone="muted" style={{ textAlign: 'center', maxWidth: 340, alignSelf: 'center', marginTop: spacing.xxl, marginBottom: spacing.lg }}>
                        {t('offer', { cap: view.cap })}
                    </AppText>
                )}
                <View style={{ marginTop: spacing.xl, gap: spacing.sm }}>
                    {view ? <FollowUp view={view} /> : failed ? <LoadFailed onRetry={() => void reload()} /> : <FollowUpSkeleton />}
                </View>
            </ScrollView>
            <ShareBar targets={targets} disabled={!view} bottomInset={insets.bottom} />
            <ShareToast signal={toast} bottom={insets.bottom + SHARE_ROW_HEIGHT + spacing.md} />
        </View>
    )
}

function Crew() {
    const { width } = useWindowDimensions()
    const size = width < 400 ? 96 : 104
    return (
        <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-end', marginTop: spacing.xxl }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            {CREW.map((buddy, index) => {
                const outer = index === 0 || index === CREW.length - 1
                return (
                    <View key={buddy.id} style={{ marginHorizontal: -size * 0.08, zIndex: outer ? 0 : 1 }}>
                        <AgentBuddy agentId={buddy.id} look={buddy.look} size={outer ? Math.round(size * 0.86) : size} facing={index < CREW.length / 2 ? 'right' : 'left'} />
                    </View>
                )
            })}
        </View>
    )
}

function LinkStrip({ view, copied, onCopy }: { view: ReferralView; copied: boolean; onCopy: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileHome.referral')
    return (
        <Pressable onPress={onCopy} accessibilityRole="button" accessibilityLabel={t('copyLink', { link: view.link })} style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: 18, backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border, borderRadius: STRIP_CORNER, opacity: pressed ? 0.8 : 1 })}>
            <AppText numberOfLines={1} style={{ flex: 1, fontSize: 16 }}>
                <AppText tone="muted" style={{ fontFamily: fonts.mono, fontSize: 16 }}>
                    {view.host}
                </AppText>
                <AppText style={{ fontFamily: fonts.semibold, fontSize: 16 }}>{view.code}</AppText>
            </AppText>
            <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }}>{copied ? <GlassStatus size="xs" animated /> : <Icon name="copy" size={18} color={theme.foreground} />}</View>
        </Pressable>
    )
}

const STATUS_TONE = { subscribed: 'green', trial: 'brand', signed_up: 'neutral', canceled: 'neutral' } as const

function FollowUp({ view }: { view: ReferralView }) {
    const t = useTranslations('mobileHome.referral')
    const theme = useTheme()
    const capped = view.monthsEarned >= view.cap
    return (
        <>
            <SectionTitle>{t('follow')}</SectionTitle>
            <Card>
                <View style={{ padding: spacing.lg, gap: spacing.md }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
                        <AppText variant="headline">{t('monthsEarned')}</AppText>
                        <AppText variant="callout" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
                            {t('monthsOf', { earned: view.monthsEarned, cap: view.cap })}
                        </AppText>
                    </View>
                    <MonthsTrack earned={view.monthsEarned} cap={view.cap} milestones={view.milestones} />
                    {capped && (
                        <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center', padding: spacing.md, borderRadius: radius.md, backgroundColor: withAlpha(theme.success, 0.1) }}>
                            <GlassStatus size="sm" tone="success" />
                            <AppText variant="footnote" style={{ flex: 1 }}>
                                {t('capped', { cap: view.cap })}
                            </AppText>
                        </View>
                    )}
                </View>
                <Separator inset={0} />
                {view.friends.length === 0 ? (
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg }}>
                        <View style={{ width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderStyle: 'dashed', borderColor: theme.mutedForeground, alignItems: 'center', justifyContent: 'center' }}>
                            <Icon name="users" size={18} color={theme.mutedForeground} />
                        </View>
                        <AppText variant="footnote" tone="muted" style={{ flex: 1 }}>
                            {t('empty')}
                        </AppText>
                    </View>
                ) : (
                    view.friends.map((friend, index) => (
                        <View key={friend.id}>
                            {index > 0 && <Separator inset={spacing.lg + 36 + spacing.md} />}
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, opacity: friend.status === 'canceled' ? 0.6 : 1 }}>
                                <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }}>
                                    <AppText variant="footnote" medium tone="muted">
                                        {(friend.name ?? friend.email ?? '?').charAt(0).toUpperCase()}
                                    </AppText>
                                </View>
                                <View style={{ flex: 1 }}>
                                    <AppText variant="callout" numberOfLines={1}>
                                        {friend.name ?? friend.email ?? ''}
                                    </AppText>
                                    {friend.name && friend.email ? (
                                        <AppText variant="caption" tone="muted" numberOfLines={1}>
                                            {friend.email}
                                        </AppText>
                                    ) : null}
                                </View>
                                <Badge label={t(`status.${friend.status}`)} tone={STATUS_TONE[friend.status]} size="xs" />
                            </View>
                        </View>
                    ))
                )}
                {view.moreFriends > 0 && (
                    <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.md }}>
                        {t('more', { count: view.moreFriends })}
                    </AppText>
                )}
            </Card>
        </>
    )
}

function FollowUpSkeleton() {
    return (
        <>
            <Skeleton style={{ width: 112, height: 12, borderRadius: 6, marginLeft: spacing.lg }} />
            <Skeleton style={{ height: 150, borderRadius: radius.lg }} />
        </>
    )
}

function LoadFailed({ onRetry }: { onRetry: () => void }) {
    const t = useTranslations('mobileHome.referral')
    const theme = useTheme()
    return (
        <Card>
            <View style={{ alignItems: 'center', gap: spacing.md, padding: spacing.xl }}>
                <Icon name="triangle-alert" size={24} color={theme.destructive} />
                <AppText variant="callout" style={{ textAlign: 'center' }}>
                    {t('loadFailed')}
                </AppText>
                <Button label={t('retry')} variant="secondary" size="sm" symbol="rotate-cw" onPress={onRetry} />
            </View>
        </Card>
    )
}
