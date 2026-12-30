import { friendlyError, type RoutineRunLine } from '@rerun/contracts'
import { useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated'
import { useLocale, useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { useChatErrorCopy } from '@/data/useCreditsOpen'
import { messageTime } from '@/lib/time'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

import { ThreadDivider } from './ThreadDivider'

// The web's `routine-runs/` lines (RER-1295): what a routine run in this conversation found, when it
// wrote nothing.
function Folded({ open, children }: { open: boolean; children: ReactNode }) {
    if (!open) return null
    return (
        <Animated.View entering={FadeIn.duration(250)} exiting={FadeOut.duration(200)} style={{ alignItems: 'center', gap: spacing.sm, paddingBottom: spacing.xs, paddingHorizontal: spacing.lg }}>
            {children}
        </Animated.View>
    )
}

function QuietRunsLine({ runs, next }: { runs: string[]; next: string | null }) {
    const t = useTranslations('mobileChat.origins.routineRuns')
    const locale = useLocale()
    const theme = useTheme()
    const [open, setOpen] = useState(false)
    const last = runs.at(-1)
    if (!last) return null
    return (
        <View>
            <ThreadDivider symbol="calendar-clock" pieces={[{ kind: 'text', text: t('quietSummary', { count: runs.length, time: messageTime(last, locale) }), shrink: true }]} expanded={open} onToggle={() => setOpen(current => !current)} />
            <Folded open={open}>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 6 }}>
                    {runs.map(at => (
                        <View key={at} style={{ height: 24, justifyContent: 'center', borderRadius: radius.pill, backgroundColor: theme.muted, paddingHorizontal: 10 }}>
                            <AppText variant="caption" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
                                {messageTime(at, locale)}
                            </AppText>
                        </View>
                    ))}
                </View>
                {next && (
                    <AppText variant="caption" tone="muted">
                        {t('nextRun', { time: messageTime(next, locale) })}
                    </AppText>
                )}
            </Folded>
        </View>
    )
}

function FailedRunLine({ at, next, error }: { at: string; next: string | null; error: string | null }) {
    const t = useTranslations('mobileChat.origins.routineRuns')
    const tErrors = useChatErrorCopy()
    const locale = useLocale()
    const theme = useTheme()
    const [open, setOpen] = useState(false)
    const time = messageTime(at, locale)
    return (
        <View>
            <ThreadDivider symbol="triangle-alert" tint={theme.destructive} pieces={[{ kind: 'text', text: next ? t('failedSummary', { time, next: messageTime(next, locale) }) : t('failedSummaryNoRetry', { time }), shrink: true }]} expanded={open} onToggle={() => setOpen(current => !current)} />
            <Folded open={open}>
                <AppText variant="caption" tone="muted" style={{ textAlign: 'center' }}>
                    {friendlyError(error ?? '', tErrors, { quoteReason: false })}
                </AppText>
            </Folded>
        </View>
    )
}

export function RoutineRunLines({ lines }: { lines: RoutineRunLine[] | undefined }) {
    return lines?.map(line => (line.kind === 'quiet' ? <QuietRunsLine key={line.key} runs={line.runs} next={line.next} /> : <FailedRunLine key={line.key} at={line.at} next={line.next} error={line.error} />))
}

// The last line of the conversation once its routine is paused.
export function PausedRoutineLine({ name }: { name: string }) {
    const t = useTranslations('mobileChat.origins.routineRuns')
    return (
        <ThreadDivider
            symbol="pause-fill"
            pieces={[
                { kind: 'name', text: name },
                { kind: 'text', text: t('paused') },
            ]}
        />
    )
}

// Over the message a routine run wrote: which routine, and when; the name opens its instruction. While
// the run is going, the line flows.
export function RoutineRunLabel({ name, at, running, onOpen }: { name: string; at: string | undefined; running: boolean; onOpen: () => void }) {
    const t = useTranslations('mobileChat.origins.routineRuns')
    const locale = useLocale()
    const theme = useTheme()
    if (running)
        return (
            <ThreadDivider
                symbol="calendar-clock"
                flowing
                pieces={[
                    { kind: 'link', text: name, onPress: onOpen, shrink: true },
                    { kind: 'text', text: t('checking') },
                ]}
            />
        )
    return (
        <Pressable onPress={onOpen} accessibilityRole="button" hitSlop={8} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: spacing.xs, opacity: pressed ? 0.5 : 1 })}>
            <Icon name="calendar-clock" size={13} color={theme.mutedForeground} />
            <AppText variant="caption" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
                {name}
            </AppText>
            {at && (
                <>
                    <AppText variant="caption" tone="muted" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                        ·
                    </AppText>
                    <AppText variant="caption" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
                        {messageTime(at, locale)}
                    </AppText>
                </>
            )}
        </Pressable>
    )
}
