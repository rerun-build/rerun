import { BlurView } from 'expo-blur'
import { Image } from 'expo-image'
import type { ReactNode } from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Icon } from '@/components/ui/Icon'
import { PillButton } from '@/components/ui/PillButton'
import type { Biometry } from '@/lib/app-lock'
import { useTheme } from '@/theme/theme'
import { spacing, withAlpha } from '@/theme/tokens'

const APP_ICON = require('../../../assets/images/icon.png') as number
const LOGO = 76

// `refused`: the phone has no screen lock left (taken off after the lock was turned on).
export type LockPhase = 'idle' | 'scanning' | 'failed' | 'lockout' | 'refused'

function AppLogo() {
    return <Image source={APP_ICON} style={{ width: LOGO, height: LOGO, borderRadius: LOGO * 0.225, borderCurve: 'continuous' }} accessibilityIgnoresInvertColors />
}

type LockScreenProps = {
    phase: LockPhase
    biometry: Biometry
    onUnlock: () => void
    onSignOut: () => void
}

// Over everything, at launch and on coming back once the delay is past. iOS draws Face ID's own glyph
// while it looks: the screen behind it stays still.
export function LockScreen({ phase, biometry, onUnlock, onSignOut }: LockScreenProps) {
    const theme = useTheme()
    const insets = useSafeAreaInsets()
    const t = useTranslations('mobileSettings.lock')
    const retry = phase === 'failed' || phase === 'lockout' || phase === 'refused'
    const message = phase === 'failed' ? t('failed', { biometry }) : phase === 'lockout' ? t('lockout', { biometry }) : phase === 'refused' ? t('noScreenLock') : null
    return (
        <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.background, paddingTop: insets.top, paddingBottom: insets.bottom + spacing.lg }]}>
            <View style={{ flex: 1, alignItems: 'center', paddingTop: '22%', paddingHorizontal: spacing.xxl, gap: spacing.lg }}>
                <AppLogo />
                <View style={{ alignItems: 'center', gap: spacing.xs }}>
                    <AppText variant="title" style={{ textAlign: 'center' }}>
                        {t('locked')}
                    </AppText>
                    {message && (
                        <AppText variant="callout" tone="muted" style={{ textAlign: 'center' }}>
                            {message}
                        </AppText>
                    )}
                </View>
            </View>
            <View style={{ paddingHorizontal: spacing.xl, gap: spacing.md, alignItems: 'stretch' }}>
                <PillButton label={retry ? t('retry', { biometry }) : t('unlock', { biometry })} icon={<Icon name={biometry === 'face' ? 'scan-face' : 'lock'} size={20} color={theme.primaryForeground} />} loading={phase === 'scanning'} onPress={onUnlock} />
                {(phase === 'lockout' || phase === 'refused') && (
                    <Pressable onPress={onSignOut} accessibilityRole="button" hitSlop={spacing.sm} style={({ pressed }) => ({ alignSelf: 'center', paddingVertical: spacing.sm, opacity: pressed ? 0.5 : 1 })}>
                        <AppText variant="callout" tone="muted">
                            {t('signOut')}
                        </AppText>
                    </Pressable>
                )}
            </View>
        </View>
    )
}

// What the app switcher shows of Rerun while it is locked: the logo on a blur of the screen, never the conversations.
export function PrivacyCover({ children }: { children?: ReactNode }) {
    const theme = useTheme()
    return (
        <View style={StyleSheet.absoluteFill}>
            {children}
            <BlurView intensity={60} tint={theme.scheme === 'dark' ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: withAlpha(theme.background, 0.5), alignItems: 'center', justifyContent: 'center' }]}>
                <AppLogo />
            </View>
        </View>
    )
}
