import { Pressable, View } from 'react-native'

import { AppText } from '@/components/ui/AppText'
import { Card, Separator } from '@/components/ui/GroupedList'
import { Icon, type IconName } from '@/components/ui/Icon'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

export type AttachAction = { key: string; label: string; icon: IconName; disabled?: boolean; onPress: () => void }

const ROW = 50
const ICON = 20

export function AttachRows({ actions }: { actions: AttachAction[] }) {
    const theme = useTheme()
    return (
        <Card>
            {actions.map((action, index) => (
                <View key={action.key} style={{ backgroundColor: theme.scheme === 'dark' ? theme.muted : theme.background }}>
                    {index > 0 && <Separator inset={spacing.lg + ICON + spacing.md} />}
                    <Pressable onPress={action.onPress} disabled={action.disabled} accessibilityRole="button" accessibilityLabel={action.label} accessibilityState={{ disabled: action.disabled }} style={({ pressed }) => ({ minHeight: ROW, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, opacity: action.disabled ? 0.4 : pressed ? 0.5 : 1 })}>
                        <Icon name={action.icon} size={ICON} color={theme.foreground} />
                        <AppText variant="body" numberOfLines={1} style={{ flex: 1 }}>
                            {action.label}
                        </AppText>
                    </Pressable>
                </View>
            ))}
        </Card>
    )
}
