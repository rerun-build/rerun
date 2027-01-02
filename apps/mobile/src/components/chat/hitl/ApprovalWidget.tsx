import { pendingApprovals, serializeApprovalDecisions, type ApprovalDecision, type ApprovalItem, type AuthorProfile } from '@rerun/contracts'
import { useRef, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AuthorAvatar } from '@/components/chat/AuthorAvatar'
import { AppText } from '@/components/ui/AppText'
import { decisionHaptic } from '@/lib/decision-haptics'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing } from '@/theme/tokens'

import { DeclineReasonForm } from './DeclineReasonForm'
import { HitlAction, HitlCard, HitlIcon } from './HitlCard'
import { HitlSteps } from './HitlSteps'
import type { HitlWidgetProps } from './registry'

// What a coworker asks leave to do, item by item. The reply leaves on its own once every item has an
// answer, written as the web writes it.
export function ApprovalWidget({ pending, onAnswer, awaitedApprover }: HitlWidgetProps) {
    if (awaitedApprover === 'resolving') return null
    if (awaitedApprover) return <WaitingApprovalRow approvals={pendingApprovals(pending.input)} approver={awaitedApprover} />
    return <ApprovalCard pending={pending} onAnswer={onAnswer} />
}

// An approval addressed to another member: one line, what it asks and who it waits on, Approve held.
function WaitingApprovalRow({ approvals, approver }: { approvals: ApprovalItem[]; approver: AuthorProfile }) {
    const t = useTranslations('mobileHitl')
    const theme = useTheme()
    const first = approvals[0]
    if (!first) return null
    const more = approvals.length - 1
    return (
        <View style={{ gap: spacing.sm, padding: spacing.md, borderRadius: radius.lg, borderCurve: 'continuous', borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <HitlIcon symbol="shield-check" beam="orange" />
                <AppText variant="callout" numberOfLines={1} style={{ flex: 1 }}>
                    {first.action}
                    {more > 0 && <AppText variant="callout" style={{ color: theme.mutedForeground }}>{` +${more}`}</AppText>}
                </AppText>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <AuthorAvatar author={approver} size={18} />
                <AppText variant="footnote" numberOfLines={1} style={{ flex: 1, color: theme.mutedForeground }}>
                    {t('approval.waitingFor', { name: approver.name })}
                </AppText>
                <View accessibilityHint={t('approval.onlyApprover', { name: approver.name })}>
                    <HitlAction label={t('approval.approve')} disabled onPress={() => {}} />
                </View>
            </View>
        </View>
    )
}

function ApprovalCard({ pending, onAnswer }: Pick<HitlWidgetProps, 'pending' | 'onAnswer'>) {
    const t = useTranslations('mobileHitl')
    const theme = useTheme()
    const approvals = pendingApprovals(pending.input)
    const [index, setIndex] = useState(0)
    const [decisions, setDecisions] = useState<(ApprovalDecision | null)[]>(() => approvals.map(() => null))
    const [declining, setDeclining] = useState(false)
    const [note, setNote] = useState('')
    const sent = useRef(false)
    const item = approvals[index]

    const decide = (decision: ApprovalDecision['decision'], note?: string) => {
        decisionHaptic(decision === 'approved')
        setDeclining(false)
        const next = decisions.map((current, at) => (at === index ? { ...item, decision, ...(note?.trim() ? { note: note.trim() } : {}) } : current))
        setDecisions(next)
        const open = next.findIndex(entry => entry === null)
        if (open >= 0) {
            setIndex(open)
            return
        }
        if (sent.current) return
        sent.current = true
        onAnswer(serializeApprovalDecisions(next.filter((entry): entry is ApprovalDecision => entry !== null)))
    }

    const startExplaining = () => {
        const current = decisions[index]
        setNote(current?.decision === 'declined' ? (current.note ?? '') : '')
        setDeclining(true)
    }

    const goTo = (at: number) => {
        setDeclining(false)
        setIndex(at)
    }

    if (!item) return null

    return (
        <HitlCard symbol="shield-check" beam="orange" label={t('approval.label')}>
            <HitlSteps
                count={approvals.length}
                index={index}
                onIndexChange={goTo}
                done={at => decisions[at] !== null}
                renderStep={at => {
                    const step = approvals[at]
                    return (
                        <>
                            <AppText variant="body">{step.action}</AppText>
                            {step.detail && (
                                <ScrollView nestedScrollEnabled style={{ maxHeight: 160, borderRadius: radius.md, backgroundColor: theme.muted }} contentContainerStyle={{ padding: spacing.md }}>
                                    <AppText variant="footnote" selectable style={{ fontFamily: fonts.mono }}>
                                        {step.detail}
                                    </AppText>
                                </ScrollView>
                            )}
                        </>
                    )
                }}
                actions={
                    declining ? undefined : (
                        <>
                            <HitlAction label={t('actions.explain')} tone="quiet" onPress={startExplaining} />
                            <HitlAction label={t('actions.notNow')} tone="destructive" onPress={() => decide('declined', decisions[index]?.decision === 'declined' ? decisions[index]?.note : undefined)} />
                            <HitlAction label={decisions[index]?.decision === 'approved' ? t('approval.approved') : t('approval.approve')} primary onPress={() => decide('approved')} />
                        </>
                    )
                }
            />
            {declining && <DeclineReasonForm note={note} onNoteChange={setNote} onBack={() => setDeclining(false)} onConfirm={() => decide('declined', note)} />}
        </HitlCard>
    )
}
