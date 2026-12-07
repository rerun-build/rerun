import { View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { CoworkerAvatar } from '@/components/ui/CoworkerAvatar'
import { TextShimmer } from '@/components/ui/TextShimmer'
import type { Coworker, RunPhase } from '@/types/coworker'
import { spacing } from '@/theme/tokens'

// Under the last message while a coworker runs: its buddy at work and the phase.
export function RunStatus({ coworker, phase }: { coworker: Pick<Coworker, 'id' | 'kind' | 'name'>; phase: RunPhase }) {
    const t = useTranslations('mobileChat.runPhase')

    return (
        <View accessibilityLiveRegion="polite" accessibilityLabel={t('label', { name: coworker.name, phase: t(phase) })} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 32 }}>
            <CoworkerAvatar coworker={{ id: coworker.id, kind: coworker.kind, status: 'working' }} size={24} facing="right" />
            <TextShimmer>
                <AppText variant="body" tone="muted">
                    {t(phase)}
                </AppText>
            </TextShimmer>
        </View>
    )
}
