import type { CoworkerEmailView } from '@rerun/contracts'
import * as Clipboard from 'expo-clipboard'
import { router } from 'expo-router'
import { useEffect, useState } from 'react'
import { Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { Icon } from '@/components/ui/Icon'
import * as Haptics from '@/lib/haptics'
import { useTheme } from '@/theme/theme'
import { fonts, spacing } from '@/theme/tokens'

const COPIED_FOR_MS = 2000

// The coworker's own address under its name: a tap opens what a mail to it may do, the button beside it
// copies it. Struck through while it receives nothing. A hub older than the levels only gives the copy.
export function CoworkerEmailLine({ agentId, email }: { agentId: string; email: CoworkerEmailView & { address: string } }) {
    const theme = useTheme()
    const t = useTranslations('mobileCoworker.details')
    const [copied, setCopied] = useState(0)
    useEffect(() => {
        if (!copied) return
        const timer = setTimeout(() => setCopied(0), COPIED_FOR_MS)
        return () => clearTimeout(timer)
    }, [copied])

    const { address } = email
    const receives = email.workspaceReceives !== false && email.level !== 'off'
    const copy = () => {
        Clipboard.setStringAsync(address)
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
        setCopied(Date.now())
    }

    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', maxWidth: '100%' }}>
            <Pressable
                testID="coworker-email"
                accessibilityRole="button"
                accessibilityLabel={email.level ? t('openEmail', { address }) : t('copyEmail', { address })}
                hitSlop={6}
                onPress={email.level ? () => router.push({ pathname: '/coworker/[id]/email', params: { id: agentId } }) : copy}
                style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexShrink: 1, paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: 8, opacity: pressed ? 0.6 : 1 })}
            >
                <Icon name="mail" size={12} color={theme.mutedForeground} />
                {/* Keyed on the strike: Android does not redraw a line-through set on a text already shown. */}
                <AppText key={receives ? 'plain' : 'struck'} variant="caption" tone="muted" numberOfLines={1} ellipsizeMode="middle" style={{ fontFamily: fonts.mono, flexShrink: 1, textDecorationLine: receives ? 'none' : 'line-through', opacity: receives ? 1 : 0.6 }}>
                    {address}
                </AppText>
            </Pressable>
            <Pressable testID="coworker-email-copy" accessibilityRole="button" accessibilityLabel={copied ? t('emailCopied') : t('copyEmail', { address })} hitSlop={8} onPress={copy} style={({ pressed }) => ({ width: 22, height: 22, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
                {copied ? <GlassStatus size="xs" animated replayKey={copied} /> : <Icon name="copy" size={12} color={theme.mutedForeground} />}
            </Pressable>
        </View>
    )
}
