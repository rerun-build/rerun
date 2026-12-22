import * as Clipboard from 'expo-clipboard'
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

// The coworker's own address under its name, copied with a tap, its lock saying a rename keeps it. Who
// may write to it is set on the web.
export function CoworkerEmailLine({ address }: { address: string }) {
    const theme = useTheme()
    const t = useTranslations('mobileCoworker.details')
    const [copied, setCopied] = useState(0)
    useEffect(() => {
        if (!copied) return
        const timer = setTimeout(() => setCopied(0), COPIED_FOR_MS)
        return () => clearTimeout(timer)
    }, [copied])

    return (
        <Pressable
            testID="coworker-email"
            accessibilityRole="button"
            accessibilityLabel={copied ? t('emailCopied') : t('copyEmail', { address })}
            accessibilityHint={t('emailKept')}
            hitSlop={6}
            onPress={() => {
                Clipboard.setStringAsync(address)
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
                setCopied(Date.now())
            }}
            style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: spacing.xs, maxWidth: '100%', paddingHorizontal: spacing.sm, paddingVertical: 2, borderRadius: 8, opacity: pressed ? 0.6 : 1 })}
        >
            <Icon name="mail" size={12} color={theme.mutedForeground} />
            <AppText variant="caption" tone="muted" numberOfLines={1} ellipsizeMode="middle" style={{ fontFamily: fonts.mono, flexShrink: 1 }}>
                {address}
            </AppText>
            <Icon name="lock" size={11} color={theme.mutedForeground} />
            <View style={{ width: 14, height: 14, alignItems: 'center', justifyContent: 'center' }}>{copied ? <GlassStatus size="xs" animated replayKey={copied} /> : <Icon name="copy" size={12} color={theme.mutedForeground} />}</View>
        </Pressable>
    )
}
