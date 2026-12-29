import { changeSchedule, localIsoDate, onceFrom, ROUTINE_MINUTES, ROUTINE_MONTH_DAYS, ROUTINE_WEEK_STEPS, ROUTINE_WEEKDAYS, toggleWeekday, type ManualSchedule } from '@rerun/contracts'
import { formatDate, weekdayName } from '@rerun/i18n/format'
import type { ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { DateTimeField } from '@/components/ui/DateTimeField'
import { Card, ICON_ROW_INSET, Separator, SettingsRow } from '@/components/ui/GroupedList'
import { SegmentedControl } from '@/components/ui/SegmentedControl'
import { showActionSheet } from '@/components/ui/system-dialogs'
import { currentLocale } from '@/i18n/translator'
import { deviceTimeZone } from '@/lib/time'
import { FADE_IN, layoutTransition } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

const EVERY_TEN_MINUTES = '*/10 * * * *'
const DAY_SIZE = 38

const dayText = (date: string) => formatDate(`${date}T12:00:00Z`, currentLocale(), { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
const clockText = (time: string) => formatDate(`2026-01-15T${time}:00Z`, currentLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })

// Android breaks a line after a slash: "Europe/" then "Paris".
const unbroken = (zone: string) => zone.replaceAll('/', '/\u2060')

type RoutineTimingCardProps = {
    manual: ManualSchedule
    // The routine's own; null is the machine's, which the phone does not know.
    timezone: string | null
    now: Date
    nextRun: Date | null
    // A cron no control writes, in words.
    customLabel: string
    disabled?: boolean
    onChange: (manual: ManualSchedule) => void
}

type Rhythm = { label: string; change: Partial<ManualSchedule> }

// When a routine runs: once at a date, or on a rhythm, and its next run.
export function RoutineTimingCard({ manual, timezone, now, nextRun, customLabel, disabled, onChange }: RoutineTimingCardProps) {
    const t = useTranslations('mobileCoworker.routineEdit')
    const tCommon = useTranslations('mobileCommon')
    const once = manual.kind === 'once'
    const patch = (change: Partial<ManualSchedule>) => onChange(changeSchedule(manual, change))

    const choose = <T,>(title: string, values: readonly T[], labelOf: (value: T) => string, onPick: (value: T) => void) =>
        showActionSheet({ title, options: [...values.map(labelOf), tCommon('actions.cancel')], cancelButtonIndex: values.length }, index => {
            if (index < values.length) onPick(values[index])
        })

    const rhythms: Rhythm[] = [
        { label: t('rhythms.every10min'), change: { kind: 'custom', cron: EVERY_TEN_MINUTES, everyWeeks: 1 } },
        { label: t('rhythms.hourly'), change: { kind: 'hourly', everyWeeks: 1 } },
        { label: t('rhythms.daily'), change: { kind: 'daily', everyWeeks: 1 } },
        ...ROUTINE_WEEK_STEPS.map(count => ({ label: t('rhythms.weekly', { count }), change: { kind: 'weekly' as const, everyWeeks: count } })),
        { label: t('rhythms.monthly'), change: { kind: 'monthly', everyWeeks: 1 } },
    ]
    const rhythmLabel =
        manual.kind === 'custom' ? (manual.cron === EVERY_TEN_MINUTES && manual.everyWeeks === 1 ? t('rhythms.every10min') : customLabel) : manual.kind === 'once' ? '' : manual.kind === 'weekly' ? t('rhythms.weekly', { count: manual.everyWeeks }) : t(`rhythms.${manual.kind}`)

    const [hour, minute] = manual.time.split(':')
    const time = <DateTimeField mode="time" icon="history" label={t('time')} value={manual.time} text={clockText(manual.time)} disabled={disabled} onChange={next => patch({ time: next })} />
    const rows: { key: string; row: ReactNode }[] = once
        ? [
              { key: 'date', row: <DateTimeField mode="date" icon="calendar" label={t('date')} value={manual.date} text={dayText(manual.date)} minimum={localIsoDate(now, timezone)} disabled={disabled} onChange={date => patch({ date })} /> },
              { key: 'time', row: time },
          ]
        : [
              { key: 'rhythm', row: <SettingsRow icon="clock" label={t('rhythm')} value={rhythmLabel} valueLines={3} accessory="chevron" disabled={disabled} onPress={() => choose(t('rhythm'), rhythms, rhythm => rhythm.label, rhythm => patch(rhythm.change))} /> },
              ...(manual.kind === 'weekly' ? [{ key: 'days', row: <DayToggles days={manual.days} disabled={disabled} onChange={days => patch({ days })} /> }] : []),
              ...(manual.kind === 'monthly' ? [{ key: 'day', row: <SettingsRow icon="calendar-clock" label={t('dayOfMonth')} value={String(manual.dayOfMonth)} accessory="chevron" disabled={disabled} onPress={() => choose(t('dayOfMonth'), ROUTINE_MONTH_DAYS, String, dayOfMonth => patch({ dayOfMonth }))} /> }] : []),
              ...(manual.kind === 'hourly' ? [{ key: 'minute', row: <SettingsRow icon="history" label={t('minute')} value={`:${minute}`} accessory="chevron" disabled={disabled} onPress={() => choose(t('minute'), ROUTINE_MINUTES, each => `:${each}`, each => patch({ time: `${hour}:${each}` }))} /> }] : []),
              ...(manual.kind === 'daily' || manual.kind === 'weekly' || manual.kind === 'monthly' ? [{ key: 'time', row: time }] : []),
          ]

    // A cron with no zone runs in the machine's: no next run rather than a wrong one.
    const next = nextRun && (once || timezone) ? formatDate(nextRun, currentLocale(), { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: timezone ?? undefined }) : null

    return (
        <View style={{ gap: spacing.sm }}>
            <SegmentedControl
                value={once ? 'once' : 'repeats'}
                onChange={mode => {
                    if (disabled) return
                    if (mode === 'once' && !once) onChange(onceFrom(manual, timezone, now, nextRun))
                    if (mode === 'repeats' && once) patch({ kind: 'weekly' })
                }}
                options={[
                    { value: 'once', label: t('once') },
                    { value: 'repeats', label: t('repeats') },
                ]}
            />
            <Animated.View layout={layoutTransition}>
                <Card>
                    {rows.map(({ key, row }, index) => (
                        <Animated.View key={key} entering={FADE_IN}>
                            {index > 0 && <Separator inset={ICON_ROW_INSET} />}
                            {row}
                        </Animated.View>
                    ))}
                </Card>
            </Animated.View>
            {next || once ? (
                <AppText variant="footnote" tone={next ? 'muted' : 'destructive'} accessibilityLiveRegion="polite" style={{ paddingHorizontal: spacing.lg }}>
                    {next ? t('nextRun', { date: next }) : t('past')}
                    {next && timezone && timezone !== deviceTimeZone() ? ` · ${unbroken(timezone)}` : ''}
                </AppText>
            ) : null}
        </View>
    )
}

function DayToggles({ days, disabled, onChange }: { days: number[]; disabled?: boolean; onChange: (days: number[]) => void }) {
    const theme = useTheme()
    const toggle = (day: number) => {
        const next = toggleWeekday(days, day)
        if (next) onChange(next)
    }
    return (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingVertical: spacing.md }}>
            {ROUTINE_WEEKDAYS.map(day => {
                const on = days.includes(day)
                return (
                    <Pressable key={day} onPress={() => toggle(day)} disabled={disabled} hitSlop={4} accessibilityRole="button" accessibilityLabel={weekdayName(day, currentLocale())} accessibilityState={{ selected: on, disabled }} style={({ pressed }) => ({ width: DAY_SIZE, height: DAY_SIZE, borderRadius: DAY_SIZE / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? theme.foreground : theme.muted, opacity: pressed ? 0.7 : 1 })}>
                        <AppText variant="footnote" medium maxFontSizeMultiplier={1.2} style={{ color: on ? theme.background : theme.mutedForeground }}>
                            {weekdayName(day, currentLocale(), 'narrow')}
                        </AppText>
                    </Pressable>
                )
            })}
        </View>
    )
}
