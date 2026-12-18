import { View } from 'react-native'
import Animated, { FadeIn } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Button } from '@/components/ui/Button'
import { CoworkerAvatar } from '@/components/ui/CoworkerAvatar'
import { PillButton } from '@/components/ui/PillButton'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

// `machine` then `waking` while the workspace starts; `ready` once its Chief of Staff answers; `slow`
// past the wait, when the person may try again or go in and let it finish behind them; `failed` when a
// step did not go through, which is only tried again.
export type SetupPhase = 'machine' | 'waking' | 'ready' | 'slow' | 'failed'

// After the last question: the machine is booked and the Chief of Staff woken, then it says hello.
export function SetupScreen({ phase, firstName, onEnter, onRetry }: { phase: SetupPhase; firstName: string | null; onEnter: () => void; onRetry: () => void }) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileOnboarding.questions.setup')
    const tErrors = useTranslations('mobileCommon.errors')
    const ready = phase === 'ready'
    const stopped = phase === 'slow' || phase === 'failed'
    const line = phase === 'failed' ? tErrors('generic') : phase === 'slow' ? t('slow') : ready ? t('ready') : phase === 'machine' ? t('machine') : t('waking')
    const title = ready ? (firstName ? t('greeting', { name: firstName }) : t('greetingNoName')) : t('title')
    return (
        <View style={{ flex: 1, backgroundColor: theme.background }}>
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.xl, paddingHorizontal: spacing.xl }}>
                <CoworkerAvatar coworker={{ id: 'foreman', kind: 'foreman', status: ready || stopped ? 'idle' : 'working' }} size={112} />
                <View style={{ alignItems: 'center', gap: spacing.sm }}>
                    <AppText variant="largeTitle" accessibilityRole="header" style={{ textAlign: 'center' }}>
                        {title}
                    </AppText>
                    <Animated.View key={line} entering={FadeIn.duration(180)}>
                        <AppText variant="callout" tone="muted" accessibilityLiveRegion="polite" style={{ textAlign: 'center' }}>
                            {line}
                        </AppText>
                    </Animated.View>
                </View>
            </View>
            <View style={{ width: '100%', maxWidth: 500, alignSelf: 'center', gap: spacing.xs, paddingHorizontal: 20, paddingBottom: insets.bottom + spacing.sm }}>
                {stopped ? (
                    <>
                        <PillButton label={t('retry')} onPress={onRetry} />
                        {phase === 'slow' && <Button label={t('enterAnyway')} variant="ghost" onPress={onEnter} />}
                    </>
                ) : (
                    <PillButton label={ready ? t('enter') : t('wait')} disabled={!ready} onPress={onEnter} />
                )}
            </View>
        </View>
    )
}
