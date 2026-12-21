import { isMeetingOngoing, isMeetingPlanned, isMeetingSettled, MEETING_PROVIDER_NAMES, meetingOfStarted, meetingStepTone, type MachineSize, type Meeting, type MeetingProvider, type MeetingStepTone, type StartedMeeting } from '@rerun/contracts'
import { formatDuration, messageTime } from '@rerun/i18n/format'
import { Image } from 'expo-image'
import { useCallback, useEffect, useState } from 'react'
import { Alert, Linking, View } from 'react-native'
import Svg, { Path, Rect } from 'react-native-svg'
import { useLocale, useTranslations } from 'use-intl'

import { ApiError } from '@/api/client'
import { actOnMeeting, fetchMeeting } from '@/api/meetings'
import { useCaller } from '@/auth/useCaller'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

const POLL_MS = 5_000
const PLANNED_POLL_MS = 60_000
const TILE = 32
const LOGO = 20
const DOT = 8
const RAIL = 12

const TEAMS_LOGO = require('../../../../assets/images/services/microsoft-teams.png')
// The same marks as apps/ui/public/services.
const MEET_PATH = 'M5.53 2.13 0 7.75h5.53zm.398 0v5.62h7.608v3.65l5.47-4.45c-.014-1.22.031-2.25-.025-3.46-.148-1.09-1.287-1.47-2.236-1.36zM23.1 4.32c-.802.295-1.358.995-2.047 1.49-2.506 2.05-4.982 4.12-7.468 6.19 3.025 2.59 6.04 5.18 9.065 7.76 1.218.671 1.428-.814 1.328-1.64v-13a.828.828 0 0 0-.877-.825zM.038 8.15v7.7h5.53v-7.7zm13.577 8.1H6.008v5.62c3.864-.006 7.737.011 11.58-.009 1.02-.07 1.618-1.12 1.468-2.07v-2.51l-5.47-4.68v3.65zm-13.577 0c.02 1.44-.041 2.88.033 4.31.162.948 1.158 1.43 2.047 1.31h3.464v-5.62z'
const ZOOM_PATH = 'M13 23.5A3.5 3.5 0 0 1 16.5 20h19A5.5 5.5 0 0 1 41 25.5v15a3.5 3.5 0 0 1-3.5 3.5h-19a5.5 5.5 0 0 1-5.5-5.5zm31 4.6 6.4-4.7c.7-.5 1.6 0 1.6.8v15.6c0 .8-.9 1.3-1.6.8L44 35.9z'

function ProviderMark({ provider }: { provider: MeetingProvider }) {
    const theme = useTheme()
    return (
        <View style={{ width: TILE, height: TILE, borderRadius: radius.sm, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center', overflow: 'hidden', backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border }}>
            {provider === 'teams' ? (
                <Image source={TEAMS_LOGO} contentFit="contain" style={{ width: LOGO, height: LOGO }} accessibilityLabel={MEETING_PROVIDER_NAMES.teams} />
            ) : provider === 'zoom' ? (
                <Svg width={LOGO} height={LOGO} viewBox="0 0 64 64" accessibilityLabel={MEETING_PROVIDER_NAMES.zoom}>
                    <Rect width={64} height={64} rx={14} fill="#0B5CFF" />
                    <Path d={ZOOM_PATH} fill="#ffffff" />
                </Svg>
            ) : (
                <Svg width={LOGO} height={LOGO} viewBox="0 0 24 24" accessibilityLabel={MEETING_PROVIDER_NAMES.meet}>
                    <Path d={MEET_PATH} fill="#00897B" />
                </Svg>
            )}
        </View>
    )
}

// The line runs through the centre of every dot, unbroken from the first step to the last.
function StepRail({ tone, first, last }: { tone: MeetingStepTone; first: boolean; last: boolean }) {
    const theme = useTheme()
    const fill = { muted: theme.mutedForeground, attention: theme.attention, destructive: theme.destructive, live: theme.success }[tone]
    const line = { position: 'absolute' as const, left: RAIL / 2 - 0.5, width: 1, backgroundColor: theme.border }
    return (
        <View style={{ width: RAIL, alignItems: 'center' }}>
            {!first && <View style={{ ...line, top: 0, height: DOT }} />}
            {!last && <View style={{ ...line, top: DOT, bottom: 0 }} />}
            <View style={{ marginTop: 4, width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: fill, opacity: tone === 'muted' ? 0.4 : 1 }} />
        </View>
    )
}

export function MeetingBlockView({ meeting, busy, onOpen, onLeave, onRetry }: { meeting: Meeting; busy: boolean; onOpen: () => void; onLeave: () => void; onRetry: () => void }) {
    const t = useTranslations('mobileCards.meeting')
    const locale = useLocale()
    const theme = useTheme()
    const ongoing = isMeetingOngoing(meeting.state)
    const lasted = meeting.state === 'ended' && meeting.elapsedMs !== undefined ? ` · ${formatDuration(meeting.elapsedMs, locale)}` : ''
    return (
        <View style={{ borderRadius: radius.lg, borderCurve: 'continuous', borderWidth: 1, borderColor: theme.border, backgroundColor: theme.muted, overflow: 'hidden' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md }}>
                <ProviderMark provider={meeting.provider} />
                <View style={{ flex: 1, minWidth: 0 }}>
                    <AppText variant="callout" medium numberOfLines={1}>
                        {meeting.title}
                    </AppText>
                    <AppText variant="footnote" tone="muted" numberOfLines={1}>
                        {MEETING_PROVIDER_NAMES[meeting.provider]}
                        {lasted}
                    </AppText>
                </View>
                {meeting.state === 'failed' ? (
                    <Button size="sm" variant="outline" label={t('retry')} loading={busy} onPress={onRetry} />
                ) : ongoing ? (
                    <View style={{ flexDirection: 'row', gap: spacing.xs }}>
                        <Button size="sm" variant="outline" label={t('open')} symbol="arrow-up-right" iconOnly onPress={onOpen} />
                        <Button size="sm" variant="ghost" label={t('leave')} symbol="log-out" iconOnly disabled={busy} onPress={onLeave} />
                    </View>
                ) : null}
            </View>
            {meeting.events.length > 0 && (
                <View style={{ borderTopWidth: 1, borderTopColor: theme.border, paddingHorizontal: spacing.md, paddingTop: spacing.sm + 2 }}>
                    {meeting.events.map((event, index) => {
                        const last = index === meeting.events.length - 1
                        return (
                            <View key={`${event.at}-${event.kind}`} style={{ flexDirection: 'row', gap: spacing.md }}>
                                <StepRail tone={meetingStepTone(event.kind, last && ongoing)} first={index === 0} last={last} />
                                <View style={{ flex: 1, minWidth: 0, paddingBottom: spacing.md }}>
                                    <AppText variant="footnote">
                                        <AppText variant="footnote" medium>
                                            {t(`event.${event.kind}`)}
                                        </AppText>
                                        <AppText variant="footnote" tone="muted">{`  ${messageTime(event.at, locale)}`}</AppText>
                                    </AppText>
                                    {event.kind === 'failed' && meeting.failure ? (
                                        <AppText variant="footnote" tone="destructive">
                                            {t(`failure.${meeting.failure}`)}
                                        </AppText>
                                    ) : null}
                                    {event.text ? (
                                        <AppText variant="footnote" tone="muted" numberOfLines={2}>
                                            {event.text}
                                        </AppText>
                                    ) : null}
                                </View>
                            </View>
                        )
                    })}
                </View>
            )}
            {meeting.recap && (
                <View style={{ borderTopWidth: 1, borderTopColor: theme.border, padding: spacing.md, gap: spacing.sm }}>
                    <AppText variant="footnote">{meeting.recap.summary}</AppText>
                    {meeting.recap.actions.length > 0 && (
                        <View style={{ gap: spacing.xs }}>
                            <AppText variant="footnote" tone="muted" medium>
                                {t('actions', { count: meeting.recap.actions.length })}
                            </AppText>
                            {meeting.recap.actions.map(action => (
                                <View key={action} style={{ flexDirection: 'row', gap: spacing.sm }}>
                                    <View style={{ marginTop: 7, width: 4, height: 4, borderRadius: 2, backgroundColor: theme.mutedForeground }} />
                                    <AppText variant="footnote" style={{ flex: 1 }}>
                                        {action}
                                    </AppText>
                                </View>
                            ))}
                        </View>
                    )}
                </View>
            )}
        </View>
    )
}

// A coworker's video call, in the chat where it was sent into it, read again every few seconds while
// the call goes on and until its summary is there. The Chief of Staff's calls draw the same card.
export function MeetingCardView({ started }: { started: StartedMeeting }) {
    const t = useTranslations('mobileCards.meeting')
    const caller = useCaller()
    const [meeting, setMeeting] = useState<Meeting | null>(null)
    const [gone, setGone] = useState(false)
    const [busy, setBusy] = useState(false)

    // A meeting the hub no longer finds (the coworker was deleted, its engine replaced) is not read again.
    const read = useCallback(async () => {
        if (!caller) return
        try {
            setMeeting(await fetchMeeting(caller, started.agentId, started.meetingId))
        } catch (error) {
            if (error instanceof ApiError && error.status === 404) setGone(true)
        }
    }, [caller, started.agentId, started.meetingId])

    const shown = meeting ?? meetingOfStarted(started)
    const settled = gone || (meeting !== null && isMeetingSettled(meeting))
    const pollMs = isMeetingPlanned(started, shown) ? PLANNED_POLL_MS : POLL_MS
    useEffect(() => {
        if (settled) return
        void read()
        const timer = setInterval(() => void read(), pollMs)
        return () => clearInterval(timer)
    }, [read, settled, pollMs])

    const act = async (action: 'leave' | 'retry') => {
        if (!caller) return
        setBusy(true)
        try {
            setMeeting(await actOnMeeting(caller, started.agentId, started.meetingId, action))
        } catch (error) {
            Alert.alert(t('actionFailed'), error instanceof Error ? error.message : undefined)
        } finally {
            setBusy(false)
        }
    }

    return <MeetingBlockView meeting={shown} busy={busy} onOpen={() => void Linking.openURL(shown.url)} onLeave={() => void act('leave')} onRetry={() => void act('retry')} />
}

// A coworker sent into a call on a machine too small for one. The machine is bought on the web: the
// app sells nothing, so the card only names the size that runs calls.
export function MeetingNeedsMachineView({ requiredSize }: { requiredSize: MachineSize }) {
    const t = useTranslations('mobileCards.meeting.needsMachine')
    const tSizes = useTranslations('mobileCards.meeting.sizes')
    const theme = useTheme()
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, borderCurve: 'continuous', borderWidth: 1, borderColor: theme.border, backgroundColor: theme.muted }}>
            <ProviderMark provider="meet" />
            <View style={{ flex: 1, minWidth: 0 }}>
                <AppText variant="callout" medium numberOfLines={1}>
                    {t('title', { size: tSizes(requiredSize) })}
                </AppText>
                <AppText variant="footnote" tone="muted" numberOfLines={1}>
                    {t('description')}
                </AppText>
            </View>
        </View>
    )
}

