import { View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import type { RoutineOfferShown } from '@/chat/useRoutineOffer'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { IconTile } from '@/components/ui/IconTile'
import { layoutTransition } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

// The web's RoutineOfferBlock, pinned above the composer: the coworker's first real mission of a
// trial, done again every morning in one tap. Once made, the same card says so.
export function RoutineOfferCard({ coworkerName, shown, onDecide }: { coworkerName: string; shown: RoutineOfferShown; onDecide: (decision: 'create' | 'dismiss') => void }) {
    const t = useTranslations('mobileCards.routineOffer')
    const theme = useTheme()
    const created = shown.state === 'created'
    return (
        <Animated.View layout={layoutTransition} style={{ padding: spacing.md, borderRadius: radius.lg, borderCurve: 'continuous', borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <IconTile symbol="calendar-clock" />
                <View style={{ flex: 1, gap: 2 }}>
                    <AppText variant="callout" medium>{created ? t('created') : t('title', { name: shown.coworkerName || coworkerName })}</AppText>
                    {!created && <AppText variant="footnote" tone="muted">{t('text')}</AppText>}
                </View>
                {created && <GlassStatus size="md" />}
            </View>
            {!created && (
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.sm, marginTop: spacing.sm }}>
                    <Button size="sm" variant="ghost" label={t('notNow')} disabled={shown.state === 'creating'} onPress={() => onDecide('dismiss')} />
                    <Button size="sm" label={t('accept')} loading={shown.state === 'creating'} onPress={() => onDecide('create')} />
                </View>
            )}
        </Animated.View>
    )
}
