import { computerCardFacts, pendingComputerAccess, screenAppName, SCREEN_GRANT_LASTING, screenGrantUntil, serializeComputerAccessDecision, type ComputerAccessDecision, type ScreenGrantDuration } from '@rerun/contracts'
import { useRef, useState } from 'react'
import { ScrollView, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { allowOnComputer } from '@/api/computers'
import { useCaller } from '@/auth/useCaller'
import { AppText } from '@/components/ui/AppText'
import { showActionSheet } from '@/components/ui/system-dialogs'
import { decisionHaptic } from '@/lib/decision-haptics'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing } from '@/theme/tokens'

import { ComputerAdminWidget } from './ComputerAdminWidget'
import { HitlAction, HitlCard } from './HitlCard'
import { McpLaunchWidget } from './McpLaunchWidget'
import type { HitlWidgetProps } from './registry'

// A coworker asks to run commands, reach files, use one window of the screen, or start one MCP server,
// on a computer linked to the workspace: the web's card, answered the same way. "Always allow", or a window kept for
// longer, is written to the computer before the answer leaves; a failed write still answers yes, once.
export function ComputerWidget(props: HitlWidgetProps) {
    const request = pendingComputerAccess(props.pending.input)
    const { mcpLaunch, admin, computerId } = computerCardFacts(props.pending.output)
    if (request.mcp) return <McpLaunchWidget {...props} server={request.mcp} launch={mcpLaunch} />
    if (request.window) return <ScreenWidget {...props} />
    const commands = <CommandsWidget {...props} />
    if (!admin || !computerId) return commands
    return (
        <ComputerAdminWidget {...props} computerId={computerId}>
            {commands}
        </ComputerAdminWidget>
    )
}

function ScreenWidget({ pending, coworkerName, onAnswer }: HitlWidgetProps) {
    const t = useTranslations('mobileHitl')
    const theme = useTheme()
    const caller = useCaller()
    const request = pendingComputerAccess(pending.input)
    const { computerId, window, lasting } = computerCardFacts(pending.output)
    const shown = window ?? (request.window ? { app: request.window.app, title: request.window.title ?? '' } : null)
    const [busy, setBusy] = useState(false)
    const [failed, setFailed] = useState(false)
    const sent = useRef(false)

    const answer = (decision: ComputerAccessDecision['decision']) => {
        if (sent.current) return
        sent.current = true
        onAnswer(serializeComputerAccessDecision({ computer: request.computer, decision }))
    }

    const allow = async (duration: ScreenGrantDuration) => {
        decisionHaptic(true)
        if (duration === 'once' || !computerId || !window || !lasting || !caller) return answer('approved')
        setBusy(true)
        try {
            await allowOnComputer(caller, computerId, { kind: 'window', agentId: lasting.agentId, agentName: lasting.agentName, app: window.app, title: window.title, until: screenGrantUntil(duration, new Date()) })
        } catch {
            setFailed(true)
        } finally {
            setBusy(false)
            answer('approved')
        }
    }

    const app = screenAppName(shown?.app ?? '')
    const chooseDuration = () =>
        showActionSheet({ title: t('computer.screen.allWindows', { app }), options: [...SCREEN_GRANT_LASTING.map(duration => t(`computer.screen.${duration}`)), t('computer.screen.cancel')], cancelButtonIndex: SCREEN_GRANT_LASTING.length }, index => {
            const duration = SCREEN_GRANT_LASTING[index]
            if (duration) void allow(duration)
        })

    return (
        <HitlCard symbol="shield-check" beam="orange" label={coworkerName ? t('computer.screen.titleBy', { coworker: coworkerName, app, computer: request.computer }) : t('computer.screen.title', { app, computer: request.computer })}>
            {request.reason ? <AppText variant="footnote">{request.reason}</AppText> : null}
            {shown && (
                <View style={{ borderRadius: radius.md, backgroundColor: theme.muted, padding: spacing.md, gap: 2 }}>
                    <AppText variant="footnote" style={{ fontWeight: '600' }}>
                        {app}
                    </AppText>
                    {shown.title ? (
                        <AppText variant="footnote" tone="muted" numberOfLines={1}>
                            {shown.title}
                        </AppText>
                    ) : null}
                </View>
            )}
            <AppText variant="footnote" tone="muted">
                {t('computer.screen.note')}
            </AppText>
            {lasting && !lasting.routines && (
                <AppText variant="footnote" style={{ color: theme.warning }}>
                    {t('computer.screen.routinesOff')}
                </AppText>
            )}
            {failed && (
                <AppText variant="footnote" tone="muted">
                    {t('computer.alwaysFailed')}
                </AppText>
            )}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'flex-end' }}>
                <HitlAction label={t('computer.deny')} tone="destructive" disabled={busy} onPress={() => {
                        decisionHaptic(false)
                        answer('declined')
                    }} />
                {lasting && computerId && <HitlAction label={t('computer.screen.longer')} disabled={busy} onPress={chooseDuration} />}
                <HitlAction label={t('computer.screen.once')} primary disabled={busy} onPress={() => void allow('once')} />
            </View>
        </HitlCard>
    )
}

function CommandsWidget({ pending, onAnswer }: HitlWidgetProps) {
    const t = useTranslations('mobileHitl')
    const theme = useTheme()
    const caller = useCaller()
    const request = pendingComputerAccess(pending.input)
    const { computerId, always } = computerCardFacts(pending.output)
    const [busy, setBusy] = useState(false)
    const [failed, setFailed] = useState(false)
    const sent = useRef(false)
    const lines = request.commands.length > 0 ? request.commands : request.paths

    const answer = (decision: ComputerAccessDecision) => {
        if (sent.current) return
        sent.current = true
        onAnswer(serializeComputerAccessDecision(decision))
    }

    const decide = async (decision: ComputerAccessDecision['decision'], keep = false) => {
        decisionHaptic(decision === 'approved')
        if (!keep || !always || !computerId || !caller) return answer({ computer: request.computer, decision })
        setBusy(true)
        try {
            await allowOnComputer(caller, computerId, always.rule === 'folder' ? { kind: 'folder', folder: always.value } : { kind: 'program', program: always.value })
            answer({ computer: request.computer, decision, always: always.value })
        } catch {
            setFailed(true)
            answer({ computer: request.computer, decision })
        } finally {
            setBusy(false)
        }
    }

    return (
        <HitlCard symbol="shield-check" beam="orange" label={request.commands.length > 0 ? t('computer.runOn', { computer: request.computer }) : t('computer.filesOn', { computer: request.computer })}>
            {request.reason ? <AppText variant="footnote">{request.reason}</AppText> : null}
            {request.cwd && request.commands.length > 0 ? (
                <AppText variant="footnote" tone="muted" style={{ fontFamily: fonts.mono }}>
                    {t('computer.inFolder', { folder: request.cwd })}
                </AppText>
            ) : null}
            <ScrollView style={{ maxHeight: 160, borderRadius: radius.md, backgroundColor: theme.muted }} contentContainerStyle={{ padding: spacing.md, gap: spacing.sm }}>
                {lines.map((line, index) => (
                    <AppText key={index} variant="footnote" style={{ fontFamily: fonts.mono }} selectable>
                        {line}
                    </AppText>
                ))}
            </ScrollView>
            {always?.interpreter && (
                <AppText variant="footnote" tone="muted">
                    {t('computer.interpreterWarning', { program: always.value })}
                </AppText>
            )}
            {always?.rule === 'folder' && computerId && (
                <AppText variant="footnote" tone="muted">
                    {t('computer.folderNote', { folder: always.value })}
                </AppText>
            )}
            {failed && (
                <AppText variant="footnote" tone="muted">
                    {t('computer.alwaysFailed')}
                </AppText>
            )}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, justifyContent: 'flex-end' }}>
                <HitlAction label={t('computer.deny')} tone="destructive" disabled={busy} onPress={() => void decide('declined')} />
                {always && computerId && <HitlAction label={always.rule === 'folder' ? t('computer.alwaysFolder') : t('computer.alwaysProgram', { program: always.value })} disabled={busy} onPress={() => void decide('approved', true)} />}
                <HitlAction label={t('computer.allow')} primary disabled={busy} onPress={() => void decide('approved')} />
            </View>
        </HitlCard>
    )
}
