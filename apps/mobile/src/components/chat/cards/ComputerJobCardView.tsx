import type { ComputerJobView, RemoteJobState, StartedComputerJob } from '@rerun/contracts'
import { formatDuration } from '@rerun/i18n/format'
import { useCallback, useEffect, useState } from 'react'
import { Alert, View } from 'react-native'
import { useLocale, useTranslations } from 'use-intl'

import { ApiError } from '@/api/client'
import { readComputerJob, stopComputerJob } from '@/api/computers'
import { useCaller } from '@/auth/useCaller'
import { AppText } from '@/components/ui/AppText'
import { Badge } from '@/components/ui/Badge'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { Skeleton } from '@/components/ui/Skeleton'
import { useTerminalComputer } from '@/data/useMentionComputers'
import { openTerminal } from '@/terminal/open-terminal'
import { useTheme } from '@/theme/theme'
import { fonts, radius, spacing } from '@/theme/tokens'

const POLL_MS = 5_000
const OFFLINE_POLL_MS = 60_000
const SHOWN_LINES = 4

type CardState = RemoteJobState | 'offline' | 'gone'
// `job`: as last read. An offline computer keeps it on the card.
type Shown = { job: ComputerJobView['job']; output: string; state: CardState; at: number }

const TONES: Record<CardState, string> = { running: 'brand', succeeded: 'green', failed: 'red', stopped: 'neutral', lost: 'orange', offline: 'neutral', gone: 'neutral' }

function shownAfter(previous: Shown | null, read: ComputerJobView): Shown {
    if (read.job) return { job: read.job, output: read.output, state: read.job.state, at: Date.now() }
    return { job: previous?.job ?? null, output: previous?.output ?? '', state: read.gone ? 'gone' : 'offline', at: previous?.at ?? Date.now() }
}

// A job a coworker started on a linked computer, in the chat where it started it: the web's card, read
// again every few seconds while the job runs, and a terminal that follows it live.
export function ComputerJobCardView({ started }: { started: StartedComputerJob }) {
    const t = useTranslations('mobileCards.computerJob')
    const locale = useLocale()
    const theme = useTheme()
    const caller = useCaller()
    const terminal = useTerminalComputer(started.computer)
    const [shown, setShown] = useState<Shown | null>(null)
    const [stopping, setStopping] = useState(false)
    const { computer, jobId, command, label } = started
    const title = label || command

    const read = useCallback(async () => {
        if (!caller) return
        try {
            const answer = await readComputerJob(caller, { computer, jobId })
            setShown(previous => shownAfter(previous, answer))
        } catch (error) {
            // Any other failure is tried again at the next tick: the job is still running over there.
            if (error instanceof ApiError && (error.status === 403 || error.status === 404)) setShown(previous => shownAfter(previous, { job: null, output: '', gone: true }))
        }
    }, [caller, computer, jobId])

    const settled = shown !== null && shown.state !== 'running' && shown.state !== 'offline'
    const pollMs = shown?.state === 'offline' ? OFFLINE_POLL_MS : POLL_MS
    useEffect(() => {
        if (settled) return
        const first = setTimeout(() => void read(), 0)
        const timer = setInterval(() => void read(), pollMs)
        return () => {
            clearTimeout(first)
            clearInterval(timer)
        }
    }, [read, settled, pollMs])

    const stop = async () => {
        if (!caller) return
        setStopping(true)
        try {
            await stopComputerJob(caller, started)
            await read()
        } catch (error) {
            Alert.alert(t('stopFailed'), error instanceof Error ? error.message : undefined)
        } finally {
            setStopping(false)
        }
    }

    const elapsed = shown?.job ? ` · ${formatDuration((shown.job.endedAt ? Date.parse(shown.job.endedAt) : shown.at) - Date.parse(shown.job.startedAt), locale)}` : ''
    const lines = (shown?.output ?? '').trimEnd().split('\n').slice(-SHOWN_LINES).join('\n')
    // Not before the state is known: Stop would land where Terminal was, under the finger.
    const opens = terminal && shown && shown.state !== 'gone'
    return (
        <View style={{ gap: spacing.md, padding: spacing.md, borderRadius: radius.lg, borderCurve: 'continuous', borderWidth: 1, borderColor: theme.border, backgroundColor: theme.muted }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <Icon name="terminal" size={16} color={theme.mutedForeground} />
                <View style={{ flex: 1, minWidth: 0 }}>
                    <AppText variant="callout" medium numberOfLines={1}>
                        {title}
                    </AppText>
                    <AppText variant="footnote" tone="muted" numberOfLines={1}>
                        {`#${computer}${elapsed}`}
                    </AppText>
                </View>
                {shown ? <Badge size="xs" tone={TONES[shown.state]} label={t(`state.${shown.state}`)} /> : <Skeleton style={{ width: 56, height: 16 }} />}
            </View>
            {lines ? (
                <AppText variant="footnote" tone={shown?.state === 'failed' ? 'destructive' : 'muted'} numberOfLines={SHOWN_LINES} style={{ fontFamily: fonts.mono, fontSize: 11, lineHeight: 16, writingDirection: 'ltr', textAlign: 'left' }}>
                    {lines}
                </AppText>
            ) : null}
            {(opens || shown?.state === 'running') && (
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm }}>
                    {opens && <Button size="sm" variant="outline" symbol="terminal" label={t('terminal')} onPress={() => openTerminal({ target: { kind: 'computer', computerId: terminal.id, jobId }, title })} />}
                    {shown?.state === 'running' && <Button size="sm" variant="outline" symbol="square" label={t('stop')} loading={stopping} onPress={() => void stop()} />}
                </View>
            )}
        </View>
    )
}
