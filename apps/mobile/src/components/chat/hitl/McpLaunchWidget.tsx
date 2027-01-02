import { computerCardFacts, mcpPlaceholderParts, pendingComputerAccess, serializeComputerAccessDecision, type ComputerAccessDecision, type McpLaunch } from '@rerun/contracts'
import { useRef, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { allowOnComputer } from '@/api/computers'
import { useCaller } from '@/auth/useCaller'
import { AppText } from '@/components/ui/AppText'
import { decisionHaptic } from '@/lib/decision-haptics'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing } from '@/theme/tokens'

import { HitlAction, HitlCard } from './HitlCard'
import type { HitlWidgetProps } from './registry'

const HIDDEN = '••••••••'

// A coworker needs one MCP server that starts on a linked computer: the web's card, answered the same
// way. The launch is kept on the computer before the yes leaves; when it cannot be kept, nothing is
// answered and the card stays, since a yes the computer did not keep would leave the server refused.
// Without a launch it can read, the card only says no.
export function McpLaunchWidget({ pending, onAnswer, server, launch }: HitlWidgetProps & { server: string; launch: McpLaunch | null }) {
    const t = useTranslations('mobileHitl.computer.mcp')
    const tComputer = useTranslations('mobileHitl.computer')
    const theme = useTheme()
    const caller = useCaller()
    const request = pendingComputerAccess(pending.input)
    const { computerId } = computerCardFacts(pending.output)
    const [busy, setBusy] = useState(false)
    const [failed, setFailed] = useState(false)
    const sent = useRef(false)

    const answer = (decision: ComputerAccessDecision['decision']) => {
        if (sent.current) return
        sent.current = true
        onAnswer(serializeComputerAccessDecision({ computer: request.computer, decision }))
    }

    const allow = async () => {
        if (!computerId || !caller || !launch) return
        setBusy(true)
        setFailed(false)
        try {
            await allowOnComputer(caller, computerId, { kind: 'mcp', ...launch })
            decisionHaptic(true)
            answer('approved')
        } catch {
            setFailed(true)
        } finally {
            setBusy(false)
        }
    }

    return (
        <HitlCard symbol="shield-check" beam="orange" label={t('title', { server, computer: request.computer })}>
            {launch && (
                <ScrollView style={{ maxHeight: 220, borderRadius: radius.md, backgroundColor: theme.muted }} contentContainerStyle={{ padding: spacing.md, gap: 2 }}>
                    <AppText variant="footnote" style={{ fontFamily: fonts.mono }} selectable>
                        {launch.executable}
                    </AppText>
                    {launch.args.map((arg, index) => (
                        <AppText key={index} variant="footnote" tone="muted" style={{ fontFamily: fonts.mono, paddingStart: spacing.md }} selectable>
                            {arg === ''
                                ? '""'
                                : mcpPlaceholderParts(arg).map((part, partIndex) =>
                                      part.variable ? (
                                          <AppText key={partIndex} variant="footnote" style={{ fontFamily: fonts.mono, backgroundColor: theme.background, color: theme.foreground }}>
                                              {part.text}
                                          </AppText>
                                      ) : (
                                          part.text
                                      )
                                  )}
                        </AppText>
                    ))}
                    {launch.env.length > 0 && <View style={{ height: 1, backgroundColor: theme.border, marginVertical: spacing.sm }} />}
                    {launch.env.map(variable => (
                        <View key={variable.name} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm }}>
                            <AppText variant="footnote" style={{ fontFamily: fonts.mono }}>
                                {variable.name}
                            </AppText>
                            {variable.fromVault ? (
                                <>
                                    <AppText variant="footnote" tone="muted" style={{ fontFamily: fonts.mono }} accessibilityLabel={t('hidden')}>
                                        {HIDDEN}
                                    </AppText>
                                    <AppText variant="caption" tone="muted">
                                        {t('vault')}
                                    </AppText>
                                </>
                            ) : (
                                <AppText variant="footnote" tone="muted" style={{ fontFamily: fonts.mono }}>
                                    {variable.value}
                                </AppText>
                            )}
                        </View>
                    ))}
                </ScrollView>
            )}
            {launch && (
                <AppText variant="footnote" tone="muted">
                    {t('exact')}
                </AppText>
            )}
            {failed && (
                <AppText variant="footnote" tone="muted">
                    {t('failed')}
                </AppText>
            )}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'flex-end' }}>
                <HitlAction
                    label={tComputer('deny')}
                    tone="destructive"
                    disabled={busy}
                    onPress={() => {
                        decisionHaptic(false)
                        answer('declined')
                    }}
                />
                {launch && <HitlAction label={t('allow')} primary disabled={busy || !computerId} onPress={() => void allow()} />}
            </View>
        </HitlCard>
    )
}
