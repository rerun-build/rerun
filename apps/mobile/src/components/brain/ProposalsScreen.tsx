import { humanAgentName, proposalChanges, proposalHeadline, type BrainProposal } from '@rerun/contracts'
import { router } from 'expo-router'
import { useState } from 'react'
import { Pressable, View } from 'react-native'
import Animated, { FadeOut, LinearTransition } from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { decideBrainProposal, fetchBrainPage, fetchBrainProposals } from '@/api/brain'
import { BrainHeader, BrainScroll, EmptyState, LargeTitle, PageIcon } from '@/components/brain/BrainParts'
import { RowsSkeleton } from '@/components/brain/BrainScreen'
import { useCaller } from '@/auth/useCaller'
import { refreshBrain, useBrain, useBrainRead } from '@/components/brain/useBrain'
import { AppText } from '@/components/ui/AppText'
import { Card } from '@/components/ui/GroupedList'
import { Icon } from '@/components/ui/Icon'
import { PillButton } from '@/components/ui/PillButton'
import { minutesSince } from '@/components/home/board'
import { useTimeAgo } from '@/lib/time'
import { useTheme } from '@/theme/theme'
import { spacing, withAlpha } from '@/theme/tokens'

// The changes coworkers propose to the Brain, each with what it moves; accepted, a page changes.
export function ProposalsScreen() {
    const t = useTranslations('mobileBrain')
    const proposals = useBrainRead('proposals', fetchBrainProposals)
    const [answered, setAnswered] = useState<string[]>([])
    const open = proposals.value?.filter(proposal => !answered.includes(proposal.id)) ?? null
    return (
        <View style={{ flex: 1 }}>
            <BrainScroll>
                <LargeTitle title={t('proposals')} />
                {!open && <RowsSkeleton />}
                {open?.length === 0 && <EmptyState icon="circle-check" title={t('proposalsEmpty')} />}
                <View style={{ gap: spacing.md, paddingHorizontal: spacing.lg, paddingTop: spacing.md }}>
                    {open?.map(proposal => (
                        <Animated.View key={proposal.id} layout={LinearTransition} exiting={FadeOut.duration(160)}>
                            <ProposalCard proposal={proposal} onAnswered={() => setAnswered(current => [...current, proposal.id])} />
                        </Animated.View>
                    ))}
                </View>
            </BrainScroll>
            <BrainHeader onBack={() => router.back()} />
        </View>
    )
}

function ProposalCard({ proposal, onAnswered }: { proposal: BrainProposal; onAnswered: () => void }) {
    const t = useTranslations('mobileBrain.proposal')
    const theme = useTheme()
    const caller = useCaller()
    const brain = useBrain()
    const timeAgo = useTimeAgo()
    const [details, setDetails] = useState(false)
    const [busy, setBusy] = useState<'accept' | 'dismiss' | null>(null)
    const changes = details ? proposalChanges(proposal) : []

    const answer = async (decision: 'accept' | 'dismiss') => {
        if (!caller) return
        setBusy(decision)
        try {
            await decideBrainProposal(caller, proposal.id, { decision })
            onAnswered()
            void brain.reload()
            if (decision === 'accept') void refreshBrain(caller, `page:${proposal.slug}`, current => fetchBrainPage(current, proposal.slug))
        } catch {
            // Already answered elsewhere, or the machine did not take it: the list says what is still open.
        } finally {
            setBusy(null)
            void refreshBrain(caller, 'proposals', fetchBrainProposals)
        }
    }

    return (
        <Card>
            <View style={{ padding: spacing.lg, gap: spacing.md }}>
                <View style={{ gap: 2 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm }}>
                        <AppText variant="headline" numberOfLines={2} style={{ flex: 1 }}>
                            {proposalHeadline(proposal, (key, values) => t(key, values))}
                        </AppText>
                        <AppText variant="caption" tone="muted">
                            {timeAgo(minutesSince(proposal.createdAt) ?? 0)}
                        </AppText>
                    </View>
                    <Pressable onPress={() => proposal.mode === 'edit' && router.push({ pathname: '/brain/page/[slug]', params: { slug: proposal.slug } })} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <AppText variant="footnote" tone="muted" numberOfLines={1}>
                            {humanAgentName(proposal.agentName)} · {proposal.title}
                        </AppText>
                        <PageIcon type={proposal.type} size={13} />
                    </Pressable>
                </View>

                {proposal.highlights.length > 0 && (
                    <View style={{ gap: 6 }}>
                        {proposal.highlights.map(fact => (
                            <View key={fact.label} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                                <AppText variant="footnote" tone="muted" numberOfLines={1} style={{ width: 72 }}>
                                    {fact.label}
                                </AppText>
                                {fact.before ? (
                                    <>
                                        <Tag text={fact.before} color={theme.destructive} struck />
                                        <Icon name="chevron-right" size={12} color={theme.mutedForeground} />
                                    </>
                                ) : (
                                    <Icon name="plus" size={13} color={theme.success} />
                                )}
                                <Tag text={fact.after} color={theme.success} />
                            </View>
                        ))}
                    </View>
                )}

                {details && (
                    <View style={{ gap: spacing.md, borderTopWidth: 1, borderTopColor: theme.border, paddingTop: spacing.md }}>
                        <AppText variant="footnote" tone="muted">
                            {proposal.reason}
                        </AppText>
                        {changes.map(change => (
                            <View key={change.key} style={{ gap: 6 }}>
                                {change.heading && (
                                    <AppText variant="footnote" medium>
                                        {change.heading}
                                    </AppText>
                                )}
                                <View style={{ borderRadius: 12, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, backgroundColor: theme.muted }}>
                                    <AppText variant="caption" tone="muted">
                                        {t('before')}
                                    </AppText>
                                    <AppText variant="footnote" tone={change.before ? 'default' : 'muted'}>
                                        {change.before || t('nothingYet')}
                                    </AppText>
                                </View>
                                <View style={{ borderRadius: 12, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, backgroundColor: withAlpha(theme.success, 0.1) }}>
                                    <AppText variant="caption" style={{ color: theme.success }}>
                                        {t('after')}
                                    </AppText>
                                    <AppText variant="footnote">{change.after || t('removed')}</AppText>
                                </View>
                            </View>
                        ))}
                    </View>
                )}

                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <Pressable onPress={() => setDetails(open => !open)} accessibilityRole="button" accessibilityState={{ expanded: details }} hitSlop={6} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                        <AppText variant="footnote" tone="muted">
                            {t('details')}
                        </AppText>
                        <Icon name={details ? 'chevron-up' : 'chevron-down'} size={14} color={theme.mutedForeground} />
                    </Pressable>
                    <View style={{ flex: 1 }} />
                    <PillButton label={t('dismiss')} variant="secondary" loading={busy === 'dismiss'} disabled={busy !== null} onPress={() => void answer('dismiss')} />
                    <PillButton label={t('accept')} loading={busy === 'accept'} disabled={busy !== null} onPress={() => void answer('accept')} />
                </View>
            </View>
        </Card>
    )
}

function Tag({ text, color, struck }: { text: string; color: string; struck?: boolean }) {
    return (
        <View style={{ borderRadius: 10, paddingHorizontal: spacing.sm, paddingVertical: 2, backgroundColor: withAlpha(color, 0.1) }}>
            <AppText variant="footnote" style={{ color, textDecorationLine: struck ? 'line-through' : 'none' }}>
                {text}
            </AppText>
        </View>
    )
}

