import { cronOfCadence, ROUTINE_RHYTHMS, routineCadence, routineKindSchema, type RoutineCadence, type RoutineDetail, type RoutineKind, type UpdateRoutineInput } from '@rerun/contracts'
import { formatDate } from '@rerun/i18n/format'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useState } from 'react'
import { Alert, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { deleteRoutine, fetchRoutine, updateRoutine } from '@/api/coworker'
import { useAuth } from '@/auth/AuthProvider'
import { LoadFailed } from '@/components/coworker/CoworkerPage'
import { whenOf } from '@/components/coworker/CoworkerRoutines'
import { SheetChrome } from '@/components/layout/SheetChrome'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { GlassButton } from '@/components/ui/GlassButton'
import { Card, ICON_ROW_INSET, Separator, SettingsRow } from '@/components/ui/GroupedList'
import { Skeleton } from '@/components/ui/Skeleton'
import { showActionSheet } from '@/components/ui/system-dialogs'
import { TextField } from '@/components/ui/TextField'
import { currentLocale } from '@/i18n/translator'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

const NAME_MAX = 120
const HOURS = Array.from({ length: 24 }, (_, hour) => hour)
const DAYS = [1, 2, 3, 4, 5, 6, 0]

// 7 January 2024 was a Sunday: day 0 of a cron.
const weekdayName = (day: number) => formatDate(Date.UTC(2024, 0, 7 + day), currentLocale(), { weekday: 'long', timeZone: 'UTC' })
const clockTime = (hour: number, minute: number) => formatDate(Date.UTC(2024, 0, 1, hour, minute), currentLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'UTC' })

type Draft = { name: string; cadence: RoutineCadence | null; body: string }

const draftOf = (routine: RoutineDetail): Draft => ({ name: routine.name, cadence: routineCadence(routine.cron, routine.everyWeeks), body: routine.body })

// What the draft changes of the routine, nothing when it changes nothing.
function changeOf(routine: RoutineDetail, draft: Draft): UpdateRoutineInput | null {
    const change: UpdateRoutineInput = {}
    const name = draft.name.trim()
    if (routine.canRename && name && name !== routine.name) change.name = name
    // Compared with the cron as the phone writes it back: `0 17 * * 7` or `00 9 * * *` are not a change.
    const read = routineCadence(routine.cron, routine.everyWeeks)
    if (draft.cadence && read) {
        const cron = cronOfCadence(draft.cadence)
        if (cron !== cronOfCadence(read)) change.cron = cron
    }
    if (!routine.script && draft.body !== routine.body) change.body = draft.body
    return Object.keys(change).length > 0 ? change : null
}

// « Edit » on a routine of the coworker's card: its name, when it runs, what it does, and Delete. The
// rest (its model, its time zone, a script, a rhythm the phone cannot write) stays on the web or in the chat.
export default function EditRoutineScreen() {
    const { id: agentId, kind: kindParam, slug } = useLocalSearchParams<{ id: string; kind: string; slug: string }>()
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const { session, me } = useAuth()
    const t = useTranslations('mobileCoworker.routineEdit')
    const tRoutines = useTranslations('mobileCoworker.routines')
    const tCommon = useTranslations('mobileCommon')
    const kind: RoutineKind | null = routineKindSchema.safeParse(kindParam).data ?? null
    const [routine, setRoutine] = useState<RoutineDetail | null>(null)
    const [draft, setDraft] = useState<Draft | null>(null)
    const [failed, setFailed] = useState(false)
    const [saving, setSaving] = useState(false)
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const caller = accessToken && workspaceId ? { accessToken, workspaceId } : null
    const errorText = (err: unknown) => (err instanceof Error ? err.message : tCommon('errors.tryAgainShortly'))

    useEffect(() => {
        if (!accessToken || !workspaceId || !kind) return
        fetchRoutine({ accessToken, workspaceId }, agentId, kind, slug).then(
            found => {
                setRoutine(found)
                setDraft(draftOf(found))
            },
            () => setFailed(true)
        )
    }, [accessToken, workspaceId, agentId, kind, slug])

    const change = routine && draft ? changeOf(routine, draft) : null
    const patch = (next: Partial<Draft>) => setDraft(current => (current ? { ...current, ...next } : current))
    const patchCadence = (next: Partial<RoutineCadence>) => setDraft(current => (current?.cadence ? { ...current, cadence: { ...current.cadence, ...next } } : current))

    const save = async () => {
        if (!caller || !kind || !change) return
        setSaving(true)
        try {
            await updateRoutine(caller, agentId, kind, slug, change)
            router.back()
        } catch (err) {
            setSaving(false)
            Alert.alert(t('saveFailed'), errorText(err))
        }
    }

    const remove = () => {
        if (!caller || !kind || !routine) return
        Alert.alert(t('deleteTitle', { name: routine.name }), undefined, [
            { text: tCommon('actions.cancel'), style: 'cancel' },
            {
                text: t('deleteConfirm'),
                style: 'destructive',
                onPress: () =>
                    deleteRoutine(caller, agentId, kind, slug)
                        .then(() => router.back())
                        .catch(err => Alert.alert(t('deleteFailed'), errorText(err))),
            },
        ])
    }

    const choose = <T,>(title: string, values: readonly T[], labelOf: (value: T) => string, onPick: (value: T) => void) =>
        showActionSheet({ title, options: [...values.map(labelOf), tCommon('actions.cancel')], cancelButtonIndex: values.length }, index => {
            if (index < values.length) onPick(values[index])
        })

    const cadence = draft?.cadence ?? null
    const timed = cadence !== null && (cadence.rhythm === 'daily' || cadence.rhythm === 'weekdays' || cadence.rhythm === 'weekly')

    // A form sheet lays out its scroll view itself: wrapped in a view, it is laid out at no height.
    return (
        <>
            <ScrollView style={{ backgroundColor: theme.background }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets contentContainerStyle={{ padding: spacing.lg, paddingTop: spacing.xl, paddingBottom: insets.bottom + spacing.xl, gap: spacing.lg }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                    <View style={{ flex: 1, alignItems: 'flex-start' }}>
                        <GlassButton symbol="x" label={tCommon('actions.cancel')} onPress={() => router.back()} />
                    </View>
                    <AppText variant="headline" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flexShrink: 1, textAlign: 'center' }}>
                        {t('title')}
                    </AppText>
                    <View style={{ flex: 1, alignItems: 'flex-end' }}>
                        <Button label={t('save')} size="sm" onPress={() => void save()} loading={saving} disabled={!change} />
                    </View>
                </View>

                {!routine || !draft ? (
                    failed || !kind ? (
                        <LoadFailed />
                    ) : (
                        <View style={{ gap: spacing.md }}>
                            <Skeleton style={{ height: 52 }} />
                            <Skeleton style={{ height: 96 }} />
                        </View>
                    )
                ) : (
                    <>
                        {routine.canRename ? <TextField id="routine-name" label={t('name')} value={draft.name} onChangeText={name => patch({ name })} maxLength={NAME_MAX} disabled={saving} /> : null}

                        <Card>
                            {routine.kind === 'trigger' ? (
                                <SettingsRow icon="zap" label={t('runsOn')} value={tRoutines('webhook')} />
                            ) : cadence ? (
                                <>
                                    <SettingsRow icon="clock" label={t('rhythm')} value={t(`rhythms.${cadence.rhythm}`)} accessory="chevron" disabled={saving} onPress={() => choose(t('rhythm'), ROUTINE_RHYTHMS, rhythm => t(`rhythms.${rhythm}`), rhythm => patchCadence({ rhythm }))} />
                                    {cadence.rhythm === 'weekly' && (
                                        <>
                                            <Separator inset={ICON_ROW_INSET} />
                                            <SettingsRow icon="calendar-clock" label={t('day')} value={weekdayName(cadence.day)} accessory="chevron" disabled={saving} onPress={() => choose(t('day'), DAYS, weekdayName, day => patchCadence({ day }))} />
                                        </>
                                    )}
                                    {timed && (
                                        <>
                                            <Separator inset={ICON_ROW_INSET} />
                                            <SettingsRow icon="history" label={t('time')} value={clockTime(cadence.hour, cadence.minute)} accessory="chevron" disabled={saving} onPress={() => choose(t('time'), HOURS, hour => clockTime(hour, cadence.minute), hour => patchCadence({ hour }))} />
                                        </>
                                    )}
                                </>
                            ) : (
                                <SettingsRow icon="clock" label={t('rhythm')} value={whenOf(routine) || undefined} />
                            )}
                        </Card>

                        {routine.script ? (
                            <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.lg }}>
                                {t('scriptOnWeb')}
                            </AppText>
                        ) : (
                            <TextField id="routine-body" label={t('body')} value={draft.body} onChangeText={body => patch({ body })} multiline disabled={saving} />
                        )}

                        <Card>
                            <SettingsRow icon="trash" label={t('delete')} tone="destructive" disabled={saving} onPress={remove} />
                        </Card>
                    </>
                )}
            </ScrollView>
            <SheetChrome />
        </>
    )
}
