import { agentKindOfEngineId, type CoworkerDomainView } from '@rerun/contracts'
import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { CoworkerEmailLine } from '@/components/coworker/CoworkerEmailLine'
import { SettingsSheet } from '@/components/settings/SettingsSheet'
import { AppText } from '@/components/ui/AppText'
import { CoworkerFace } from '@/components/ui/CoworkerFace'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { CardFooter, GROUPED_ROW_HEIGHT, Rows, Section, SettingsRow } from '@/components/ui/GroupedList'
import { Icon } from '@/components/ui/Icon'
import { Skeleton } from '@/components/ui/Skeleton'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

import { useCoworkerDomain } from './useCoworkerDomain'

const FACE_SIZE = 32
const DOMAIN_ICON = 22

type OwnDomain = NonNullable<CoworkerDomainView['domain']>

function StatusDot({ status }: { status: OwnDomain['status'] }) {
    const theme = useTheme()
    if (status === 'verified') return <GlassStatus size="xs" />
    return <View style={{ width: 8, height: 8, borderRadius: radius.pill, backgroundColor: status === 'pending' ? theme.warning : theme.destructive }} />
}

// A domain is long: its status goes under it rather than beside it, so neither is cut.
function OwnDomainRow({ domain }: { domain: OwnDomain }) {
    const t = useTranslations('mobileSettings.email')
    const theme = useTheme()
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: GROUPED_ROW_HEIGHT, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
            <Icon name="globe" size={DOMAIN_ICON} color={theme.foreground} />
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <AppText variant="body" numberOfLines={1} ellipsizeMode="middle">
                    {domain.domain}
                </AppText>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <StatusDot status={domain.status} />
                    <AppText variant="footnote" tone="muted">
                        {t(`status.${domain.status}`)}
                    </AppText>
                </View>
            </View>
        </View>
    )
}

// The Email page of the settings, read only: the domain the coworkers' addresses are on, then each
// address, copied with a tap. The domain is added and checked on the web.
export function CoworkerDomainScreen() {
    const t = useTranslations('mobileSettings.email')
    const view = useCoworkerDomain()

    return (
        <SettingsSheet title={t('title')}>
            {!view ? (
                <View style={{ gap: spacing.md }}>
                    <Skeleton style={{ height: 56, borderRadius: radius.xl }} />
                    <Skeleton style={{ height: 168, borderRadius: radius.xl }} />
                </View>
            ) : (
                <>
                    <Section title={t('domain')}>
                        {view.domain ? <OwnDomainRow domain={view.domain} /> : <SettingsRow icon="globe" label={view.sharedDomain} />}
                    </Section>
                    {view.domain?.problem && view.domain.status !== 'verified' ? <CardFooter>{t(`problems.${view.domain.problem}`)}</CardFooter> : null}
                    <Section title={t('coworkers')}>
                        <Rows>
                            {view.coworkers.map(coworker => (
                                <View key={coworker.agentId} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
                                    <CoworkerFace coworker={{ id: coworker.agentId, kind: agentKindOfEngineId(coworker.agentId), status: 'idle' }} size={FACE_SIZE} animated={false} />
                                    <View style={{ flex: 1, minWidth: 0, alignItems: 'flex-start' }}>
                                        <AppText variant="body" numberOfLines={1} style={{ paddingHorizontal: spacing.sm }}>
                                            {coworker.name}
                                        </AppText>
                                        <CoworkerEmailLine agentId={coworker.agentId} email={{ address: coworker.address }} />
                                    </View>
                                </View>
                            ))}
                        </Rows>
                    </Section>
                </>
            )}
        </SettingsSheet>
    )
}
