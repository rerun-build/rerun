import type { HealthKind, HealthSource } from '@rerun/contracts'
import { View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { EventRow } from '@/components/chat/cards/EventRow'
import { ConnectorLogo } from '@/components/connectors/ConnectorLogo'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/GroupedList'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { Icon } from '@/components/ui/Icon'
import { useBrandName } from '@/data/useBrand'
import { FADE_IN } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

import { HEALTH_CONNECTOR, healthConnector, type HealthSharing } from './health-model'

// Both stores want this said before the phone asks: what leaves it, when, what for, and who reads it.
export function HealthDisclosure({ onPrivacy, coworkerName, inset = spacing.lg }: { onPrivacy: (() => void) | null; coworkerName?: string; inset?: number }) {
    const theme = useTheme()
    const t = useTranslations('mobileConnectors.health')
    const brand = useBrandName()
    return (
        <AppText variant="footnote" tone="muted" style={{ paddingHorizontal: inset }}>
            {coworkerName ? t('disclosureTo', { brand, coworker: coworkerName }) : t('disclosure', { brand })}
            {onPrivacy && (
                <AppText variant="footnote" style={{ color: theme.brandText }} onPress={onPrivacy} suppressHighlighting>
                    {` ${t('privacy')}`}
                </AppText>
            )}
        </AppText>
    )
}

// Why the figures may be late or missing, and where the phone settles it.
export function HealthNotice({ notice, onOpenSettings }: { notice: NonNullable<HealthSharing['notice']>; onOpenSettings: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileConnectors.health')
    const action = { background: t('backgroundAction'), backgroundUnavailable: null, noData: t('noDataAction', { source: HEALTH_CONNECTOR.name }) }[notice]
    return (
        <Animated.View entering={FADE_IN}>
            <Card>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
                    <Icon name="triangle-alert" size={20} color={theme.warning} />
                    <AppText variant="callout" style={{ flex: 1 }}>
                        {t(notice === 'noData' ? 'noData' : 'background')}
                    </AppText>
                    {action && <Button size="sm" variant="outline" label={action} onPress={onOpenSettings} />}
                </View>
            </Card>
        </Animated.View>
    )
}

// What the card leaves in the thread once shared.
export function HealthSharedRow({ coworkerName, source, kinds }: { coworkerName: string; source: HealthSource; kinds: readonly HealthKind[] }) {
    const t = useTranslations('mobileConnectors.health')
    return (
        <Animated.View entering={FADE_IN}>
            <EventRow symbol="heart" icon={<ConnectorLogo app={healthConnector(source)} size={28} />} title={t('shared', { coworker: coworkerName })} note={kinds.map(kind => t(`kinds.${kind}`)).join(' · ')} trailing={<GlassStatus size="sm" />} />
        </Animated.View>
    )
}
