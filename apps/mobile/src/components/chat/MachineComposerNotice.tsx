import type { EngineTransition, MachineBackupView } from '@rerun/contracts'
import type { ReactNode } from 'react'
import { View } from 'react-native'
import Animated from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { MACHINE_STATE_ICON } from '@/components/home/MachineTransitionBanner'
import { BackupRing } from '@/components/home/WorkspaceLogoBackup'
import { AppText } from '@/components/ui/AppText'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { Icon } from '@/components/ui/Icon'
import { useChatMachineNotice, useMachineBackup } from '@/data/machine-transition'
import { RISE_IN_BLOCK, SINK_OUT_BLOCK } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'

// What a chat's composer does with the machine: the notice over it, and whether sending waits for
// the engine to answer again. A backup is only said: the engine keeps answering.
export function useChatMachineGate(): { notice: ReactNode; sendBlocked: boolean } {
    const state = useChatMachineNotice()
    const backup = useMachineBackup()
    if (state) return { notice: <MachineComposerNotice state={state} />, sendBlocked: state !== 'back' }
    return { notice: backup && <BackupComposerNotice backup={backup} />, sendBlocked: false }
}

// Opaque: the conversation scrolls under it.
function NoticeSurface({ mark, children }: { mark: ReactNode; children: ReactNode }) {
    const theme = useTheme()
    return (
        <Animated.View entering={RISE_IN_BLOCK} exiting={SINK_OUT_BLOCK} accessibilityLiveRegion="polite" style={{ paddingHorizontal: spacing.md }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderRadius: radius.lg, borderCurve: 'continuous', borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card }}>
                {mark}
                <AppText variant="footnote" tone="muted" numberOfLines={2} style={{ flex: 1 }}>
                    {children}
                </AppText>
            </View>
        </Animated.View>
    )
}

// Over the composer while the engine is away, so a message written meanwhile knows where it stands,
// then a moment to say the machine is back.
function MachineComposerNotice({ state }: { state: EngineTransition | 'back' }) {
    const theme = useTheme()
    const t = useTranslations('mobileHome.machineState')
    return (
        <NoticeSurface mark={state === 'back' ? <GlassStatus size="xs" /> : <Icon name={MACHINE_STATE_ICON[state]} size={14} color={theme.mutedForeground} />}>
            <AppText variant="footnote" medium>
                {t(`${state}.title`)}
            </AppText>
            {' · '}
            {state === 'back' ? t('back.description') : t('composer')}
        </NoticeSurface>
    )
}

function BackupComposerNotice({ backup }: { backup: MachineBackupView }) {
    const t = useTranslations('mobileHome.machineBackup')
    const minutesLeft = backup === 'done' ? null : backup.minutesLeft
    return (
        <NoticeSurface mark={backup === 'done' ? <GlassStatus size="xs" animated /> : <BackupRing backup={backup} size={14} stroke={2.4} />}>
            <AppText variant="footnote" medium>
                {backup === 'done' ? t('done') : t('running')}
            </AppText>
            {minutesLeft !== null && ` · ${minutesLeft < 1 ? t('almostDone') : t('left', { minutes: Math.round(minutesLeft) })}`}
        </NoticeSurface>
    )
}
