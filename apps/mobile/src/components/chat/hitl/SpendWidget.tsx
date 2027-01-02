import { MICROS_PER_CREDIT, creditsFromMicros, formatCredits, pendingSpend, readSpendQuote, serializeSpendDecision, type SpendDecision } from '@rerun/contracts'
import { useRef, useState } from 'react'
import { View } from 'react-native'
import { useLocale, useTranslations } from 'use-intl'

import { setPaidDataAlwaysAllow } from '@/api/paid-data'
import { useCaller } from '@/auth/useCaller'
import { AppText } from '@/components/ui/AppText'
import { decisionHaptic } from '@/lib/decision-haptics'
import { openInPhoneBrowser } from '@/lib/url'
import { usePurchaseSheet, useStoreBilling } from '@/store/useStoreBilling'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

import { HitlAction, HitlCard } from './HitlCard'
import type { HitlWidgetProps } from './registry'

// What a coworker asks leave to spend on paid data, priced by the hub, answered the way the web
// answers it. "Not now" declines at once: the coworker finishes with its free tools.
export function SpendWidget({ pending, agentId, onAnswer, webUrl }: HitlWidgetProps) {
    const t = useTranslations('mobileHitl')
    const tTools = useTranslations('tools')
    const tBilling = useTranslations('mobileBilling.spend')
    const locale = useLocale()
    const theme = useTheme()
    const caller = useCaller()
    const addCredit = usePurchaseSheet('credit')
    const { billing } = useStoreBilling()
    const [busy, setBusy] = useState(false)
    const [failed, setFailed] = useState(false)
    const sent = useRef(false)
    const quote = readSpendQuote(pending.output)
    if (!quote) return null
    const request = pendingSpend(pending.input)
    // The credit the workspace had when the hub priced it, or the balance read since (credit just
    // bought in the store's sheet). Topping up goes through the store where it sells the credit, the
    // web otherwise.
    const creditLeftMicros = Math.max(quote.creditLeftMicros, (billing?.credits ?? 0) * MICROS_PER_CREDIT)
    const short = quote.totalMicros > creditLeftMicros

    const answer = (decision: SpendDecision) => {
        if (sent.current) return
        sent.current = true
        onAnswer(serializeSpendDecision(decision))
    }

    const decide = async (decision: SpendDecision['decision'], always = false) => {
        decisionHaptic(decision === 'approved')
        if (!always || !caller) return answer({ purpose: request.purpose, decision })
        setBusy(true)
        try {
            await setPaidDataAlwaysAllow(caller, agentId, true)
            answer({ purpose: request.purpose, decision, always: true })
        } catch {
            // The approval still stands, held to its estimate: only the setting could not be written.
            setFailed(true)
            answer({ purpose: request.purpose, decision })
        } finally {
            setBusy(false)
        }
    }

    return (
        <HitlCard symbol="circle-dollar-sign" beam="orange" label={request.purpose}>
            {request.soFar && (
                <AppText variant="footnote" tone="muted">
                    {request.soFar}
                </AppText>
            )}
            <View style={{ gap: spacing.xs, padding: spacing.md, borderRadius: radius.md, backgroundColor: theme.muted }}>
                {quote.lines.map((line, index) => (
                    <View key={index} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                        <AppText variant="footnote" numberOfLines={1} style={{ flex: 1 }}>
                            {tTools(`paidData.${line.capability}`)}
                        </AppText>
                        <AppText variant="caption" tone="muted">
                            ×{line.units}
                        </AppText>
                        <AppText variant="footnote" tone="muted" style={{ minWidth: 40, textAlign: 'right' }}>
                            {formatCredits(line.micros, locale)}
                        </AppText>
                    </View>
                ))}
                <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: spacing.sm, paddingTop: spacing.xs, borderTopWidth: 1, borderTopColor: theme.border }}>
                    <AppText variant="caption" tone="muted">
                        {t('spend.estimatedTotal')}
                    </AppText>
                    <AppText variant="callout" medium>
                        ~{formatCredits(quote.totalMicros, locale)} {t('spend.creditsUnit', { count: creditsFromMicros(quote.totalMicros) })}
                    </AppText>
                </View>
            </View>
            {short && (
                <AppText variant="footnote" tone="destructive">
                    {addCredit ? tBilling('creditsShort', { amount: formatCredits(quote.creditLeftMicros, locale), count: creditsFromMicros(quote.creditLeftMicros) }) : t('spend.creditsShort', { amount: formatCredits(quote.creditLeftMicros, locale), count: creditsFromMicros(quote.creditLeftMicros) })}
                </AppText>
            )}
            {failed && (
                <AppText variant="footnote" tone="muted">
                    {t('spend.alwaysAllowFailed')}
                </AppText>
            )}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'flex-end' }}>
                <HitlAction label={t('actions.notNow')} tone="destructive" disabled={busy} onPress={() => void decide('declined')} />
                {short ? (
                    <HitlAction label={t('spend.addCredits')} primary onPress={addCredit ?? (() => void openInPhoneBrowser(webUrl))} />
                ) : (
                    <>
                        <HitlAction label={t('spend.alwaysAllow')} disabled={busy} onPress={() => void decide('approved', true)} />
                        <HitlAction label={t('spend.approveOnce')} primary disabled={busy} onPress={() => void decide('approved')} />
                    </>
                )}
            </View>
        </HitlCard>
    )
}
