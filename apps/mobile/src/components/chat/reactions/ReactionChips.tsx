import type { ReactionChip } from '@rerun/contracts'
import { Pressable, View } from 'react-native'
import Animated, { FadeIn } from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { useTheme } from '@/theme/theme'
import { MOTION } from '@/theme/motion'
import { brand, radius, spacing, withAlpha } from '@/theme/tokens'


const CHIP = 28

// The emojis set on a message, under its bubble: a tap adds or takes back the person's own.
export function ReactionChips({ reactions, side, onToggle, onShowAll }: { reactions: readonly ReactionChip[]; side: 'left' | 'right'; onToggle: (emoji: string) => void; onShowAll?: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.reactions')
    if (reactions.length === 0) return null
    return (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs, marginTop: -spacing.xs, justifyContent: side === 'right' ? 'flex-end' : 'flex-start', paddingHorizontal: spacing.sm }}>
            {reactions.map(reaction => (
                <Animated.View key={reaction.emoji} entering={FadeIn.duration(MOTION.fast)}>
                    <Pressable
                        onPress={() => onToggle(reaction.emoji)}
                        onLongPress={onShowAll}
                        accessibilityRole="button"
                        accessibilityState={{ selected: reaction.mine }}
                        accessibilityLabel={t('chip', { emoji: reaction.emoji, count: reaction.count, mine: String(reaction.mine) })}
                        style={({ pressed }) => ({
                            height: CHIP,
                            minWidth: CHIP + 8,
                            paddingHorizontal: spacing.sm,
                            borderRadius: radius.pill,
                            borderWidth: 2,
                            borderColor: theme.background,
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 4,
                            opacity: pressed ? 0.6 : 1,
                            backgroundColor: reaction.mine ? withAlpha(theme.scheme === 'dark' ? brand.soft : brand.base, theme.scheme === 'dark' ? 0.3 : 0.14) : theme.muted,
                        })}
                    >
                        <AppText maxFontSizeMultiplier={1.2} style={{ fontSize: 15, lineHeight: 18 }}>
                            {reaction.emoji}
                        </AppText>
                        {reaction.count > 1 && (
                            <AppText variant="caption" medium maxFontSizeMultiplier={1.2} style={{ fontVariant: ['tabular-nums'], color: reaction.mine ? (theme.scheme === 'dark' ? brand.soft : brand.base) : theme.mutedForeground }}>
                                {reaction.count}
                            </AppText>
                        )}
                    </Pressable>
                </Animated.View>
            ))}
        </View>
    )
}
