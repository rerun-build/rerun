import { HEALTH_KINDS, type HealthKind } from '@rerun/contracts'
import { formatDuration, formatNumber } from '@rerun/i18n/format'
import { useEffect, useRef, type ReactNode } from 'react'
import { ScrollView, View, type ScrollViewInstance } from 'react-native'
import Animated from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useLocale, useTranslations } from 'use-intl'

import { SheetHead } from '@/components/connectors/ConnectSheet'
import { Card, Rows, SettingsRow, SwitchRow } from '@/components/ui/GroupedList'
import { PillButton } from '@/components/ui/PillButton'
import { useBrandName } from '@/data/useBrand'
import { FADE_IN } from '@/theme/motion'
import { spacing } from '@/theme/tokens'

import { HealthDisclosure, HealthNotice } from './HealthParts'
import { HEALTH_CONNECTOR, HEALTH_ICONS, type HealthLatest, type HealthSharing } from './health-model'

type HealthSheetProps = {
    sharing: HealthSharing
    onKind: (kind: HealthKind, on: boolean) => void
    // Android's own permission screen, or Google Play when Health Connect is not there.
    onContinue: () => void
    onOpenHealthConnect: () => void
    onStop: () => void
    onClose: () => void
    onPrivacy: (() => void) | null
    access?: ReactNode
}

function useLatestWords(latest: HealthLatest): Partial<Record<HealthKind, string>> {
    const locale = useLocale()
    const t = useTranslations('mobileConnectors.health')
    const { steps, sleepMinutes, restingBeats, workouts } = latest
    return {
        steps: steps === undefined ? undefined : formatNumber(steps, locale),
        sleep: sleepMinutes === undefined ? undefined : formatDuration(sleepMinutes * 60_000, locale),
        heart: restingBeats === undefined ? undefined : t('bpm', { value: restingBeats }),
        workouts: workouts === undefined ? undefined : formatNumber(workouts, locale),
    }
}

// Health Connect, or Apple Health, as an app of the Vault: the same sheet picks what is shared, then shows it.
export function HealthSheet({ sharing, onKind, onContinue, onOpenHealthConnect, onStop, onClose, onPrivacy, access }: HealthSheetProps) {
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileConnectors.health')
    const tSheet = useTranslations('mobileConnectors.sheet')
    const brand = useBrandName()
    const { phase } = sharing
    const source = HEALTH_CONNECTOR.name
    const latest = useLatestWords(sharing.latest)
    const on = phase === 'on'
    const asking = phase === 'asking'
    const scroll = useRef<ScrollViewInstance>(null)
    useEffect(() => scroll.current?.scrollTo({ y: 0, animated: false }), [on])

    let head: ReactNode
    let footer: ReactNode
    if (phase === 'missing' || phase === 'refused') {
        const missing = phase === 'missing'
        head = <SheetHead connector={HEALTH_CONNECTOR} badge="failed" title={t(missing ? 'missingTitle' : 'refusedTitle', { source })} body={missing ? t('missingBody') : t('refusedBody', { brand, source })} />
        footer = (
            <>
                <PillButton label={t(missing ? 'missingAction' : 'refusedAction', { source })} onPress={missing ? onContinue : onOpenHealthConnect} />
                <PillButton label={tSheet('cancel')} variant="secondary" onPress={onClose} />
            </>
        )
    } else {
        head = <SheetHead connector={HEALTH_CONNECTOR} badge={on ? 'success' : undefined} title={on ? t('connected', { source }) : source} body={on ? (sharing.syncedAgo ? t('synced', sharing.syncedAgo) : undefined) : t('summary')} />
        footer = on ? (
            <PillButton label={tSheet('done')} onPress={onClose} />
        ) : (
            <>
                <PillButton label={tSheet('continue')} loading={asking} disabled={asking || sharing.kinds.length === 0} onPress={onContinue} />
                <PillButton label={tSheet('cancel')} variant="secondary" onPress={onClose} />
            </>
        )
    }

    const picks = phase === 'off' || asking || on
    return (
        <ScrollView ref={scroll} nestedScrollEnabled contentContainerStyle={{ paddingTop: spacing.xl, paddingBottom: Math.max(insets.bottom, spacing.lg) }}>
            <View style={{ width: '100%', maxWidth: 540, alignSelf: 'center', gap: spacing.xl }}>
                {head}
                {picks && (
                    <View style={{ gap: spacing.lg, paddingHorizontal: 20 }}>
                        {on && sharing.notice && <HealthNotice notice={sharing.notice} onOpenSettings={onOpenHealthConnect} />}
                        <Card>
                            <Rows>
                                {HEALTH_KINDS.map(kind => {
                                    const refused = on && sharing.notAllowed.includes(kind)
                                    if (refused) return <SettingsRow key={kind} icon={HEALTH_ICONS[kind]} label={t(`kinds.${kind}`)} value={t('notAllowed')} accessory="external" onPress={onOpenHealthConnect} />
                                    return <SwitchRow key={kind} icon={HEALTH_ICONS[kind]} label={t(`kinds.${kind}`)} detail={on && sharing.kinds.includes(kind) && latest[kind] ? `${t(`when.${kind}`)} · ${latest[kind]}` : undefined} value={sharing.kinds.includes(kind)} disabled={asking} onValueChange={value => onKind(kind, value)} />
                                })}
                            </Rows>
                        </Card>
                        {!on && <HealthDisclosure onPrivacy={onPrivacy} />}
                        {on && access && <Animated.View entering={FADE_IN}>{access}</Animated.View>}
                        {on && (
                            <Card>
                                <SettingsRow icon="circle-stop" label={t('stop')} tone="destructive" onPress={onStop} />
                            </Card>
                        )}
                    </View>
                )}
                <View style={{ gap: spacing.sm, paddingHorizontal: 20 }}>{footer}</View>
            </View>
        </ScrollView>
    )
}
