import { QUICK_REACTIONS, type ReactionChip } from '@rerun/contracts'
import { Pressable, View } from 'react-native'
import Animated, { FadeIn } from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { GlassSurface } from '@/components/ui/GlassSurface'
import { Icon } from '@/components/ui/Icon'
import { MOTION } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { radius, spacing, withAlpha } from '@/theme/tokens'


export const REACTION_BAR_HEIGHT = 52
const BAR_MAX_WIDTH = 400
const MORE_MIN_SIZE = 24

// The quick reactions and `+`, on glass, above a message held down.
export function ReactionBar({ reactions, width, onReact, onMore }: { reactions: readonly ReactionChip[]; width: number; onReact: (emoji: string) => void; onMore: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileChat.reactions')
    const barWidth = Math.min(BAR_MAX_WIDTH, width)
    const slot = Math.min(44, (barWidth - spacing.sm * 2) / (QUICK_REACTIONS.length + 1))
    const moreSize = Math.max(MORE_MIN_SIZE, slot - 8)
    return (
        <GlassSurface isInteractive colorScheme={theme.scheme} glassEffectStyle="regular" style={{ height: REACTION_BAR_HEIGHT, borderRadius: radius.pill, paddingHorizontal: spacing.sm, flexDirection: 'row', alignItems: 'center', overflow: 'hidden' }}>
            {QUICK_REACTIONS.map(({ emoji, key }, index) => {
                const mine = reactions.some(reaction => reaction.emoji === emoji && reaction.mine)
                return (
                    <Animated.View key={key} entering={FadeIn.delay(60 + index * 20).duration(MOTION.fast)}>
                        <Pressable onPress={() => onReact(emoji)} accessibilityRole="button" accessibilityLabel={t(`names.${key}`)} accessibilityState={{ selected: mine }} style={({ pressed }) => ({ width: slot, height: slot, borderRadius: slot / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: mine ? withAlpha(theme.foreground, 0.1) : 'transparent', transform: [{ scale: pressed ? 1.18 : 1 }] })}>
                            <AppText maxFontSizeMultiplier={1} style={{ fontSize: Math.round(slot * 0.66), lineHeight: Math.round(slot * 0.8) }}>
                                {emoji}
                            </AppText>
                        </Pressable>
                    </Animated.View>
                )
            })}
            <View style={{ width: slot, height: slot, alignItems: 'center', justifyContent: 'center' }}>
                <Pressable onPress={onMore} accessibilityRole="button" accessibilityLabel={t('more')} style={({ pressed }) => ({ width: moreSize, height: moreSize, borderRadius: moreSize / 2, borderWidth: 1, borderColor: theme.border, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}>
                    <Icon name="plus" size={18} color={theme.mutedForeground} />
                </Pressable>
            </View>
        </GlassSurface>
    )
}
