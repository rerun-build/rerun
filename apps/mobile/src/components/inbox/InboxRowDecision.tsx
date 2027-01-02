import type { ConversationDecision, ConversationReply } from '@rerun/contracts'
import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { ApiError } from '@/api/client'
import { replyToConversation } from '@/api/chat'
import { fetchConversationDecision } from '@/api/inbox'
import { useCaller } from '@/auth/useCaller'
import type { ConversationRowItem } from '@/components/inbox/inbox'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { decisionHaptic } from '@/lib/decision-haptics'
import * as Haptics from '@/lib/haptics'
import { FADE_IN } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

// Long enough to read the receipt, short enough that the row is gone before the next look: the web's.
const RECEIPT_MS = 1400

const DECIDES: ReadonlySet<string> = new Set(['awaiting_question', 'awaiting_approval'])

type Phase = { step: 'asking' } | { step: 'sending' } | { step: 'failed' } | { step: 'sent'; receipt: string }
const ASKING: Phase = { step: 'asking' }

/**
 * The buttons of a « Needs you » row, only when there is a decision to make: Approve / Decline for one
 * approval, the options of one question. Anything else (words, several questions, an app to connect)
 * is answered in the conversation the row opens. `onHold` while the answer is on its way and its receipt
 * shows, for the list to keep the row its next read drops; `onSettled` once the receipt was read, or when
 * the request had been answered elsewhere already.
 */
export function InboxRowDecision({ item, onHold, onSettled }: { item: ConversationRowItem; onHold: (item: ConversationRowItem, held: boolean) => void; onSettled: (item: ConversationRowItem) => void }) {
    const caller = useCaller()
    const theme = useTheme()
    const t = useTranslations('mobileHome.inbox.decision')
    const asks = DECIDES.has(item.status) && item.count === 1
    // What was read and answered belongs to one request: the same conversation asking again starts over.
    const version = `${item.sessionId}@${item.status}@${item.updatedAt ?? ''}`
    const [decision, setDecision] = useState<{ version: string; value: ConversationDecision } | null>(null)
    const [answer, setAnswer] = useState<{ version: string; phase: Phase } | null>(null)
    const phase: Phase = answer?.version === version ? answer.phase : ASKING
    const setPhase = (next: Phase) => setAnswer({ version, phase: next })
    const settled = useRef(onSettled)
    const hold = useRef(onHold)
    useEffect(() => {
        settled.current = onSettled
        hold.current = onHold
    })

    useEffect(() => {
        if (!asks || !caller) return
        let cancelled = false
        fetchConversationDecision(caller, item.sessionId)
            .then(value => !cancelled && setDecision({ version, value }))
            .catch(() => {})
        return () => {
            cancelled = true
        }
    }, [asks, caller, item.sessionId, version])

    useEffect(() => {
        if (phase.step !== 'sent') return
        const timer = setTimeout(() => settled.current(item), RECEIPT_MS)
        return () => clearTimeout(timer)
    }, [phase, item])

    const current = decision?.version === version ? decision.value : null
    if (!asks || !current) return null

    const send = (reply: ConversationReply, receipt: string) => {
        if (!caller) return
        if (reply.action === 'reply') Haptics.selectionAsync()
        if (reply.action === 'deny') decisionHaptic(false)
        hold.current(item, true)
        setPhase({ step: 'sending' })
        replyToConversation(caller, item.sessionId, reply)
            .then(() => {
                if (reply.action === 'approve') decisionHaptic(true)
                setPhase({ step: 'sent', receipt })
            })
            .catch(error => {
                // Answered meanwhile from the conversation, another device or a teammate: the row has nothing left to ask.
                if (error instanceof ApiError && error.status === 409) settled.current(item)
                else {
                    hold.current(item, false)
                    setPhase({ step: 'failed' })
                }
            })
    }

    if (phase.step === 'sent') {
        return (
            <Animated.View entering={FADE_IN} accessibilityLiveRegion="polite" style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingTop: spacing.sm }}>
                <GlassStatus tone="success" size="xs" animated />
                <AppText variant="footnote" medium numberOfLines={1} style={{ flexShrink: 1, color: theme.success }}>
                    {phase.receipt}
                </AppText>
            </Animated.View>
        )
    }

    const held = phase.step === 'sending'
    const { toolCallId } = current
    return (
        <View style={{ gap: spacing.xs, paddingTop: spacing.sm }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                {current.form === 'decide' ? (
                    <>
                        <Button size="sm" label={t('approve')} disabled={held} onPress={() => send({ action: 'approve', toolCallId }, t('approved'))} />
                        <Button size="sm" variant="outline" label={t('decline')} disabled={held} onPress={() => send({ action: 'deny', toolCallId }, t('declined'))} />
                    </>
                ) : (
                    current.choices.map(choice => <Button key={choice} size="sm" variant="outline" label={choice} disabled={held} onPress={() => send({ action: 'reply', toolCallId, text: choice }, t('sent', { answer: choice }))} />)
                )}
            </View>
            {phase.step === 'failed' && (
                <AppText variant="footnote" tone="destructive">
                    {t('failed')}
                </AppText>
            )}
        </View>
    )
}
