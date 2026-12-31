import { validTimeZone, type RoutineView } from '@rerun/contracts'
import { formatContact, formatList, fullDateTime } from '@rerun/i18n/format'
import { Fragment } from 'react'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { OPEN_LOCK, type ManageLock } from '@/auth/access'
import { AddOnLogo } from '@/components/settings/addons/AddOnLogo'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { Card, GROUPED_ROW_HEIGHT, Separator } from '@/components/ui/GroupedList'
import { Skeleton } from '@/components/ui/Skeleton'
import { Switch } from '@/components/ui/Switch'
import { currentLocale, translatorFor } from '@/i18n/translator'
import { spacing } from '@/theme/tokens'
import { webHost } from '@/config/environment'

import { CoworkerPage, LoadFailed } from './CoworkerPage'

const LOGO = 32

export const routineKey = (routine: Pick<RoutineView, 'kind' | 'slug'>) => `${routine.kind}:${routine.slug}`

// The cron's own words come from the hub, in English.
export function whenOf(routine: RoutineView): string {
    if (routine.cronLabel) return routine.cronLabel
    if (routine.addon) return translatorFor('mobileSettings')(`addOns.name.${routine.addon}`)
    const t = translatorFor('mobileCoworker')
    if (routine.messages) {
        const locale = currentLocale()
        return routine.messages.names
            ? formatList(
                  routine.messages.names.map(name => formatContact(name, locale)),
                  locale
              )
            : t('routines.anyMessage')
    }
    if (routine.runAt) return t('routines.once', { date: fullDateTime(routine.runAt, currentLocale(), validTimeZone(routine.timezone)) })
    return routine.kind === 'trigger' ? t('routines.webhook') : ''
}

type RoutineRowProps = { routine: RoutineView; saving: boolean; running: boolean; readOnly: boolean; onToggle: (enabled: boolean) => void; onRunNow: () => void; onEdit: () => void }

// Running one only takes using the coworker, so a read-only switch leaves "Run now" as it is; "Edit"
// takes managing it.
function RoutineRow({ routine, saving, running, readOnly, onToggle, onRunNow, onEdit }: RoutineRowProps) {
    const t = useTranslations('mobileCoworker.routines')
    const when = whenOf(routine)
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: GROUPED_ROW_HEIGHT + 8, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
            {routine.addon ? <AddOnLogo slug={routine.addon} size={LOGO} /> : null}
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <AppText variant="body" medium numberOfLines={1}>
                    {routine.name}
                </AppText>
                {when ? (
                    <AppText variant="footnote" tone="muted" numberOfLines={2}>
                        {when}
                    </AppText>
                ) : null}
                {(routine.kind === 'schedule' || !readOnly) && (
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm }}>
                        {routine.kind === 'schedule' && <Button label={t('runNow')} size="sm" variant="outline" symbol="play-fill" loading={running} onPress={onRunNow} />}
                        {!readOnly && <Button label={t('edit')} size="sm" variant="outline" symbol="pencil" onPress={onEdit} />}
                    </View>
                )}
            </View>
            <Switch value={routine.enabled} disabled={saving || readOnly} onValueChange={onToggle} accessibilityLabel={routine.name} />
        </View>
    )
}

function RoutinesSkeleton() {
    return (
        <Card>
            {[0, 1].map(index => (
                <Fragment key={index}>
                    {index > 0 && <Separator />}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: GROUPED_ROW_HEIGHT + 8, paddingHorizontal: spacing.lg }}>
                        <View style={{ flex: 1, gap: 6 }}>
                            <Skeleton style={{ width: [130, 100][index], height: 14 }} />
                            <Skeleton style={{ width: [90, 150][index], height: 12 }} />
                        </View>
                        <Skeleton style={{ width: 51, height: 31, borderRadius: 16 }} />
                    </View>
                </Fragment>
            ))}
        </Card>
    )
}

type CoworkerRoutinesProps = {
    name: string
    // Null while on its way.
    routines: RoutineView[] | null
    savingKeys: string[]
    runningKeys: string[]
    onToggle: (routine: RoutineView, enabled: boolean) => void
    onRunNow: (routine: RoutineView) => void
    onEdit: (routine: RoutineView) => void
    failed?: boolean
    // The hub refused the list: its sentence stands in for the routines.
    refusal?: string | null
    // Whether the caller can switch the coworker's routines, and why not when they cannot.
    lock?: ManageLock
    onBack: () => void
}

// What the coworker runs on its own, each with its switch, "Edit", and "Run now" for a scheduled task.
// Creating one goes through the chat.
export function CoworkerRoutines({ name, routines, savingKeys, runningKeys, onToggle, onRunNow, onEdit, failed, refusal, lock = OPEN_LOCK, onBack }: CoworkerRoutinesProps) {
    const t = useTranslations('mobileCoworker.routines')
    const tAccess = useTranslations('mobileCoworker.access')
    return (
        <CoworkerPage title={t('title')} onBack={onBack}>
            <View style={{ gap: spacing.sm }}>
                {!routines ? (
                    refusal ? null : failed ? (
                        <LoadFailed />
                    ) : (
                        <RoutinesSkeleton />
                    )
                ) : routines.length === 0 ? (
                    <Card>
                        <View style={{ padding: spacing.lg }}>
                            <AppText variant="body" tone="muted">
                                {t('empty')}
                            </AppText>
                        </View>
                    </Card>
                ) : (
                    <Card>
                        {routines.map((routine, index) => (
                            <Fragment key={routineKey(routine)}>
                                {index > 0 && <Separator />}
                                <RoutineRow routine={routine} saving={savingKeys.includes(routineKey(routine))} running={runningKeys.includes(routineKey(routine))} readOnly={lock.locked} onToggle={enabled => onToggle(routine, enabled)} onRunNow={() => onRunNow(routine)} onEdit={() => onEdit(routine)} />
                            </Fragment>
                        ))}
                    </Card>
                )}
                {routines && failed && <LoadFailed />}
                <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: spacing.lg }}>
                    {refusal ?? (lock.reason ? tAccess(lock.reason, { host: webHost }) : t('askInChat', { name }))}
                </AppText>
            </View>
        </CoworkerPage>
    )
}
