import { Alert, Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

// What waits on the person in this coworker's conversations, automatic ones included, and clearing it.
// `onConfirm` rejects when the hub could not set them aside.
export type MarkAllReadProps = { count: number; onConfirm: () => Promise<void> }

function useConfirmMarkAllRead({ onConfirm }: MarkAllReadProps) {
    const t = useTranslations('mobileChat.panel.markAllRead')
    const tCommon = useTranslations('mobileCommon.actions')
    const markAll = () => onConfirm().catch(err => Alert.alert(t('failed'), err instanceof Error ? err.message : undefined))
    return () =>
        Alert.alert(t('title'), t('description'), [
            { text: tCommon('cancel'), style: 'cancel' },
            { text: t('confirm'), onPress: () => void markAll() },
        ])
}

// A line under the filters: how many wait on the person, and the action. Nothing waits: no line.
export function MarkAllReadLine(props: MarkAllReadProps) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.panel.markAllRead')
    const confirm = useConfirmMarkAllRead(props)
    if (props.count === 0) return null
    return (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingHorizontal: spacing.lg + spacing.sm, paddingTop: spacing.sm }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: theme.brandText }} />
                <AppText variant="footnote" tone="muted" maxFontSizeMultiplier={1.4}>
                    {t('waiting', { count: props.count })}
                </AppText>
            </View>
            <Pressable onPress={confirm} accessibilityRole="button" hitSlop={10} style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })}>
                <AppText variant="footnote" medium maxFontSizeMultiplier={1.4}>
                    {t('action')}
                </AppText>
            </Pressable>
        </View>
    )
}
