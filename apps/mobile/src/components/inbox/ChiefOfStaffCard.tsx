import { FOREMAN_AGENT_ID } from '@rerun/contracts'
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { fetchCheckinPoints } from '@/api/inbox'
import { useCaller } from '@/auth/useCaller'
import type { InboxRowItem } from '@/components/inbox/inbox'
import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { CoworkerFace } from '@/components/ui/CoworkerFace'
import { FADE_IN, layoutTransition } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { brand, radius, spacing } from '@/theme/tokens'

const FACE = 40

/**
 * What the Chief of Staff has to tell on its own (a morning recap, a heads-up gathered from the
 * coworkers), pinned on top of « Needs you », as on the web: its title, its points, and a button that
 * opens its conversation. It shows once its points are read, so it never grows under the reader's eyes.
 */
export function ChiefOfStaffCard({ recap, onOpen }: { recap: InboxRowItem; onOpen: (recap: InboxRowItem) => void }) {
    const caller = useCaller()
    const theme = useTheme()
    const t = useTranslations('mobileHome.inbox.recap')
    const [points, setPoints] = useState<{ sessionId: string; list: string[] } | null>(null)

    useEffect(() => {
        if (!caller) return
        let cancelled = false
        fetchCheckinPoints(caller, recap.sessionId)
            .catch(() => [])
            .then(list => !cancelled && setPoints({ sessionId: recap.sessionId, list }))
        return () => {
            cancelled = true
        }
    }, [caller, recap.sessionId])

    if (points?.sessionId !== recap.sessionId) return null
    return (
        <Animated.View entering={FADE_IN} layout={layoutTransition} style={{ marginHorizontal: spacing.lg, marginBottom: spacing.md, padding: spacing.lg, gap: spacing.sm, borderRadius: radius.xl, borderCurve: 'continuous', backgroundColor: theme.card }}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md }}>
                <AppText variant="headline" maxFontSizeMultiplier={1.4} style={{ flex: 1 }}>
                    {recap.title}
                </AppText>
                <CoworkerFace coworker={{ id: FOREMAN_AGENT_ID, kind: 'foreman', status: 'idle' }} size={FACE} animated={false} />
            </View>
            {points.list.length > 0 && (
                <View style={{ gap: spacing.xs }}>
                    {points.list.map((point, index) => (
                        <View key={index} style={{ flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm }}>
                            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: theme.scheme === 'dark' ? brand.soft : brand.base, transform: [{ translateY: -2 }] }} />
                            <AppText variant="footnote" numberOfLines={2} maxFontSizeMultiplier={1.4} style={{ flex: 1 }}>
                                {point}
                            </AppText>
                        </View>
                    ))}
                </View>
            )}
            <View style={{ flexDirection: 'row', paddingTop: spacing.xs }}>
                <Button size="sm" label={t('open')} onPress={() => onOpen(recap)} />
            </View>
        </Animated.View>
    )
}
