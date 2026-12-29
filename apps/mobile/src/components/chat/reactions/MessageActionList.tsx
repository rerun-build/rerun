import { Fragment } from 'react'
import { Pressable, View } from 'react-native'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Icon, type IconName } from '@/components/ui/Icon'
import { useTheme } from '@/theme/theme'
import { spacing } from '@/theme/tokens'

import type { MessageAction } from './reactions'

const ACTION_ICONS: Record<MessageAction, IconName> = { reply: 'reply', copy: 'copy', select: 'square-dashed', share: 'share', edit: 'pencil', regenerate: 'rotate-cw', readAloud: 'audio-waveform', stopReading: 'square', copyLink: 'link', fork: 'git-fork', delete: 'trash' }
export const ACTION_ROW_HEIGHT = 44

// The rows of a message's menu, Delete set apart at the end.
export function MessageActionList({ actions, onAction }: { actions: readonly MessageAction[]; onAction: (action: MessageAction) => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.messageActions')
    return (
        <View>
            {actions.map(action => {
                const destructive = action === 'delete'
                const color = destructive ? theme.destructive : theme.foreground
                return (
                    <Fragment key={action}>
                        {destructive && <View style={{ height: 1, marginVertical: spacing.xs, backgroundColor: theme.border }} />}
                        <Pressable onPress={() => onAction(action)} accessibilityRole="button" accessibilityLabel={t(action)} style={({ pressed }) => ({ height: ACTION_ROW_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, backgroundColor: pressed ? theme.muted : 'transparent' })}>
                            <Icon name={ACTION_ICONS[action]} size={20} color={color} />
                            <AppText maxFontSizeMultiplier={1.3} style={{ fontSize: 17, lineHeight: 22, color }}>
                                {t(action)}
                            </AppText>
                        </Pressable>
                    </Fragment>
                )
            })}
        </View>
    )
}
