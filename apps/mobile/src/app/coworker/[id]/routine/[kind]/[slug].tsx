import { nextRunOf, readTiming, routineKindSchema, runAtIso, sameTiming, timingOf, validTimeZone, writeTiming, type ManualSchedule, type RoutineDetail, type RoutineKind, type UpdateRoutineInput } from '@rerun/contracts'
import { router, useLocalSearchParams } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { Alert, ScrollView, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { deleteRoutine, fetchRoutine, updateRoutine } from '@/api/coworker'
import { useAuth } from '@/auth/AuthProvider'
import { LoadFailed } from '@/components/coworker/CoworkerPage'
import { whenOf } from '@/components/coworker/CoworkerRoutines'
import { RoutineTimingCard } from '@/components/coworker/RoutineTimingCard'
import { SheetChrome } from '@/components/layout/SheetChrome'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { GlassButton } from '@/components/ui/GlassButton'
import { Card, SettingsRow } from '@/components/ui/GroupedList'
import { Skeleton } from '@/components/ui/Skeleton'
import { TextField } from '@/components/ui/TextField'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

const NAME_MAX = 120
const CLOCK_MS = 30_000

// `manual` is null for a routine whose timing the phone only shows: a trigger, or one of an older hub.
type Draft = { name: string; manual: ManualSchedule | null; body: string }

const savedTiming = (routine: RoutineDetail) => timingOf(routine, routine.timezone)

function draftOf(routine: RoutineDetail): Draft {
    const editable = routine.kind === 'schedule' && routine.weeksFrom !== undefined
    return { name: routine.name, manual: editable ? readTiming(savedTiming(routine)) : null, body: routine.body }
}

// What the draft changes of the routine, nothing when it changes nothing.
function changeOf(routine: RoutineDetail, draft: Draft): UpdateRoutineInput | null {
    const change: UpdateRoutineInput = {}
    const name = draft.name.trim()
    if (routine.canRename && name && name !== routine.name) change.name = name
    // Compared with the timing as the phone writes it back: `0 17 * * 7` or `00 9 * * *` are not a change.
    const timing = draft.manual && writeTiming(draft.manual)
    if (timing && !sameTiming(timing, writeTiming(readTiming(savedTiming(routine))))) {
        if (timing.mode === 'cron') {
            change.cron = timing.cron
            change.everyWeeks = timing.everyWeeks ?? 1
        } else change.runAt = runAtIso(timing.runAtLocal, routine.timezone) ?? undefined
    }
    if (!routine.script && draft.body !== routine.body) change.body = draft.body
    return Object.keys(change).length > 0 ? change : null
}

// « Edit » on a routine of the coworker's card: its name, when it runs, what it does, and Delete. The
// rest (its model, its time zone, a script) stays on the web or in the chat.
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
    const [now, setNow] = useState(() => new Date())
    const accessToken = session?.access_token
    const workspaceId = me?.workspace.id
    const caller = accessToken && workspaceId ? { accessToken, workspaceId } : null
    const errorText = (err: unknown) => (err instanceof Error ? err.message : tCommon('errors.tryAgainShortly'))

    useEffect(() => {
        if (!accessToken || !workspaceId || !kind) return
        fetchRoutine({ accessToken, workspaceId }, agentId, kind, slug).then(
            detail => {
                const found = { ...detail, timezone: validTimeZone(detail.timezone) ?? null }
                setRoutine(found)
                setDraft(draftOf(found))
            },
            () => setFailed(true)
        )
    }, [accessToken, workspaceId, agentId, kind, slug])

    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), CLOCK_MS)
        return () => clearInterval(timer)
    }, [])

    const manual = draft?.manual ?? null
    const nextRun = useMemo(() => (routine && manual ? nextRunOf(writeTiming(manual), routine.timezone, now, routine) : null), [routine, manual, now])
    const change = routine && draft ? changeOf(routine, draft) : null
    const patch = (next: Partial<Draft>) => setDraft(current => (current ? { ...current, ...next } : current))
    // A date already past is not saved, unless it is the routine's own.
    const late = change !== null && 'runAt' in change && !nextRun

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

    // The trigger of an add-on goes with its setting: it is not deleted on its own.
    const addon = routine?.addon ?? null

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
                        <Button label={t('save')} size="sm" onPress={() => void save()} loading={saving} disabled={!change || late} />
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

                        {addon ? (
                            <Card>
                                <SettingsRow icon="puzzle" label={t('runsOn')} value={whenOf(routine)} accessory="chevron" disabled={saving} onPress={() => router.push({ pathname: '/settings/add-ons/[slug]', params: { slug: addon } })} />
                            </Card>
                        ) : manual ? (
                            <RoutineTimingCard manual={manual} timezone={routine.timezone} now={now} nextRun={nextRun} customLabel={whenOf(routine)} disabled={saving} onChange={next => patch({ manual: next })} />
                        ) : (
                            <Card>{routine.kind === 'trigger' ? <SettingsRow icon="zap" label={t('runsOn')} value={tRoutines('webhook')} /> : <SettingsRow icon="clock" label={t('rhythm')} value={whenOf(routine) || undefined} />}</Card>
                        )}

                        {routine.script ? (
                            <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.lg }}>
                                {t('scriptOnWeb')}
                            </AppText>
                        ) : (
                            <TextField id="routine-body" label={t('body')} value={draft.body} onChangeText={body => patch({ body })} multiline disabled={saving} />
                        )}

                        {addon ? null : (
                            <Card>
                                <SettingsRow icon="trash" label={t('delete')} tone="destructive" disabled={saving} onPress={remove} />
                            </Card>
                        )}
                    </>
                )}
            </ScrollView>
            <SheetChrome />
        </>
    )
}
