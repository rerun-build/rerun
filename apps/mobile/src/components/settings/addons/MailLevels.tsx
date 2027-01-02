import { COWORKER_MAIL_LEVELS, isCoworkerMailLevel, type AddonSummary, type CoworkerMailLevel } from '@rerun/contracts'
import { router } from 'expo-router'
import { Fragment } from 'react'
import { Alert, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { setAddOnMailLevels } from '@/api/addons'
import { AppText } from '@/components/ui/AppText'
import { Card, CardFooter, SectionTitle, Separator, SettingsRow } from '@/components/ui/GroupedList'
import { MenuToggle, ValueMenu } from '@/components/ui/NativeMenu'
import { spacing } from '@/theme/tokens'

import { sharedMailLevel, withMailLevel, type AddOnCoworker } from './add-ons'
import { AddOnCoworkerRow, FACE_INSET } from './AddOnCoworkerRow'
import type { AddOnChange } from './useAddOns'

// Every coworker on its mail level, under one row that sets them all.
export function MailLevels({ addOn, change }: { addOn: AddonSummary; change: AddOnChange }) {
    const t = useTranslations('mobileSettings.addOns')
    const tLevel = useTranslations('mobileCoworker.email.level')
    const tAccess = useTranslations('mobileCoworker.access')
    const tCommon = useTranslations('mobileCommon')
    const mailOff = addOn.receivesMail === false
    const reached = addOn.coworkers.filter(coworker => !coworker.locked)
    const shared = sharedMailLevel(addOn.coworkers)
    const sharedValue = shared ? tLevel(`${shared}.title`) : t('mail.mixed')
    const options = COWORKER_MAIL_LEVELS.map(level => ({ value: level, label: tLevel(`${level}.title`) }))
    const note = mailOff ? t('mailOff') : reached.length < addOn.coworkers.length ? tAccess('role') : null

    const set = (coworkers: AddOnCoworker[], level: CoworkerMailLevel) => {
        const moved = coworkers.filter(coworker => coworker.mailLevel !== level).map(coworker => coworker.id)
        if (moved.length === 0) return
        change(withMailLevel(addOn, moved, level), caller =>
            setAddOnMailLevels(
                caller,
                moved.map(coworkerId => ({ coworkerId, level }))
            )
        )
    }
    // Levels that differ were set by hand: they are written over only once the person said so.
    const setAll = (level: CoworkerMailLevel) => {
        if (sharedMailLevel(reached)) return set(reached, level)
        Alert.alert(t('mail.setAllTitle', { count: reached.length, level: tLevel(`${level}.title`) }), undefined, [
            { text: tCommon('actions.cancel'), style: 'cancel' },
            { text: t('mail.setAll'), onPress: () => set(reached, level) },
        ])
    }

    return (
        <View style={{ gap: spacing.md }}>
            <SectionTitle>{t('mail.title')}</SectionTitle>
            <Card>
                <SettingsRow testID="mail-level-all" icon="users" label={t('mail.all')} value={sharedValue} menu={mailOff || reached.length === 0 ? undefined : { options, selected: shared ?? [], onPick: value => isCoworkerMailLevel(value) && setAll(value) }} />
            </Card>
            <Card>
                {addOn.coworkers.map((coworker, index) => {
                    const level = coworker.mailLevel ?? 'open'
                    const value = tLevel(`${level}.title`)
                    return (
                        <Fragment key={coworker.id}>
                            {index > 0 && <Separator inset={FACE_INSET} />}
                            <AddOnCoworkerRow coworker={coworker} detail={coworker.detail} onOpen={() => router.push({ pathname: '/coworker/[id]/email', params: { id: coworker.id } })}>
                                {coworker.locked || mailOff ? (
                                    <AppText testID={`mail-level-${coworker.id}`} variant="body" tone="muted" style={{ opacity: 0.45 }}>
                                        {value}
                                    </AppText>
                                ) : (
                                    <View testID={`mail-level-${coworker.id}`}>
                                        <ValueMenu label={coworker.name} value={value}>
                                            {options.map(option => (
                                                <MenuToggle key={option.value} label={option.label} isOn={option.value === level} onChange={() => set([coworker], option.value)} />
                                            ))}
                                        </ValueMenu>
                                    </View>
                                )}
                            </AddOnCoworkerRow>
                        </Fragment>
                    )
                })}
            </Card>
            {note ? <CardFooter>{note}</CardFooter> : null}
        </View>
    )
}
