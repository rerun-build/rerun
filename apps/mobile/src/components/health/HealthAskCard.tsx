import { HEALTH_KINDS, type HealthKind } from '@rerun/contracts'
import { Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { HitlAction, HitlCard } from '@/components/chat/hitl/HitlCard'
import { AppText } from '@/components/ui/AppText'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { Icon } from '@/components/ui/Icon'
import { useBrandName } from '@/data/useBrand'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

import { HealthDisclosure, HealthSharedRow } from './HealthParts'
import { HEALTH_CONNECTOR, HEALTH_ICONS, HEALTH_SOURCE, type HealthSharing } from './health-model'

function KindPick({ kind, on, disabled, onChange }: { kind: HealthKind; on: boolean; disabled: boolean; onChange: (on: boolean) => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileConnectors.health')
    return (
        <Pressable onPress={() => onChange(!on)} disabled={disabled} accessibilityRole="checkbox" accessibilityState={{ checked: on, disabled }} accessibilityLabel={t(`kinds.${kind}`)} style={({ pressed }) => ({ flex: 1, alignItems: 'center', gap: 6, paddingVertical: spacing.md, borderRadius: radius.md, borderCurve: 'continuous', backgroundColor: theme.muted, opacity: pressed ? 0.7 : 1 })}>
            <View style={{ position: 'absolute', top: 6, end: 6 }}>{on && <GlassStatus size="xs" animated />}</View>
            <Icon name={HEALTH_ICONS[kind]} size={22} color={on ? theme.foreground : theme.mutedForeground} style={{ opacity: on ? 1 : 0.5 }} />
            <AppText variant="caption" tone={on ? 'default' : 'muted'} numberOfLines={2} style={{ textAlign: 'center' }}>
                {t(`kinds.${kind}`)}
            </AppText>
        </Pressable>
    )
}

type HealthAskCardProps = {
    coworkerName: string
    sharing: HealthSharing
    onKind: (kind: HealthKind, on: boolean) => void
    onShare: () => void
    onOpenHealthConnect: () => void
    onLater: () => void
    onPrivacy: (() => void) | null
}

// A coworker that needs the person's health data asks for it where they talk; only it gets to read it.
export function HealthAskCard({ coworkerName, sharing, onKind, onShare, onOpenHealthConnect, onLater, onPrivacy }: HealthAskCardProps) {
    const t = useTranslations('mobileConnectors.health')
    const brand = useBrandName()
    const { phase } = sharing
    if (phase === 'on') return <HealthSharedRow coworkerName={coworkerName} source={HEALTH_SOURCE} kinds={sharing.kinds} />
    const blocked = phase === 'missing' || phase === 'refused'
    const asking = phase === 'asking'
    return (
        <HitlCard symbol="heart" label={t('ask', { coworker: coworkerName })}>
            {blocked ? (
                <AppText variant="callout" tone="muted">
                    {phase === 'missing' ? t('missingBody') : t('refusedBody', { brand, source: HEALTH_CONNECTOR.name })}
                </AppText>
            ) : (
                <>
                    <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                        {HEALTH_KINDS.map(kind => (
                            <KindPick key={kind} kind={kind} on={sharing.kinds.includes(kind)} disabled={asking} onChange={on => onKind(kind, on)} />
                        ))}
                    </View>
                    <HealthDisclosure onPrivacy={onPrivacy} coworkerName={coworkerName} inset={0} />
                </>
            )}
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                <HitlAction primary label={blocked ? t(phase === 'missing' ? 'missingAction' : 'refusedAction', { source: HEALTH_CONNECTOR.name }) : t('askShare')} disabled={asking || (!blocked && sharing.kinds.length === 0)} onPress={blocked ? onOpenHealthConnect : onShare} />
                <HitlAction tone="quiet" label={t('askLater')} onPress={onLater} />
            </View>
        </HitlCard>
    )
}
