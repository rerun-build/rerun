import { Image, type ImageSource } from 'expo-image'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'

import { AppText } from '@/components/ui/AppText'
import { Icon, type IconName } from '@/components/ui/Icon'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

type ShareTargetId = 'more' | 'messages' | 'whatsapp' | 'mail' | 'save' | 'copy'

export type ShareTarget = { id: ShareTargetId; label: string; icon?: IconName; logo?: ImageSource; onPress: () => void }

const BUTTON = 56
const ITEM = 72
// The bar at the default text size, for what sits above it (a toast).
export const SHARE_ROW_HEIGHT = 118

// The row of places a link or a card goes to, under a hairline at the bottom of a sheet: a row that
// scrolls when there are more than fit (a coworker's cards), spread over the width otherwise.
export function ShareBar({ targets, layout = 'spread', disabled = false, bottomInset }: { targets: ShareTarget[]; layout?: 'scroll' | 'spread'; disabled?: boolean; bottomInset: number }) {
    const theme = useTheme()
    const buttons = targets.map(target => <ShareButton key={target.id} target={target} disabled={disabled} wraps={layout === 'scroll'} />)
    return (
        <View style={{ borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.border, paddingTop: spacing.lg, paddingBottom: bottomInset + spacing.sm, opacity: disabled ? 0.4 : 1 }} accessibilityState={{ disabled }}>
            {layout === 'scroll' ? (
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.lg, gap: spacing.xs }}>
                    {buttons}
                </ScrollView>
            ) : (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: spacing.md }}>{buttons}</View>
            )}
        </View>
    )
}

function ShareButton({ target, disabled, wraps }: { target: ShareTarget; disabled: boolean; wraps: boolean }) {
    const theme = useTheme()
    return (
        <Pressable onPress={target.onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={target.label} testID={`share-${target.id}`} style={({ pressed }) => ({ width: ITEM, alignItems: 'center', gap: 6, opacity: pressed ? 0.7 : 1 })}>
            <View style={{ width: BUTTON, height: BUTTON, borderRadius: BUTTON / 2, backgroundColor: theme.muted, alignItems: 'center', justifyContent: 'center' }}>
                {target.logo ? <Image source={target.logo} contentFit="contain" style={{ width: 28, height: 28 }} /> : target.icon ? <Icon name={target.icon} size={24} color={theme.foreground} /> : null}
            </View>
            <AppText variant="caption" numberOfLines={wraps ? 2 : 1} maxFontSizeMultiplier={1.2} style={{ textAlign: 'center' }}>
                {target.label}
            </AppText>
        </Pressable>
    )
}
