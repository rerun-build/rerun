import { formatList } from '@rerun/i18n/format'
import { ActivityIndicator, Pressable, View } from 'react-native'
import Animated, { useAnimatedStyle, useDerivedValue, withTiming } from 'react-native-reanimated'
import { useLocale, useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { Icon, type IconName } from '@/components/ui/Icon'
import { ProviderLogo } from '@/components/ui/ProviderLogo'
import { ctaRelief } from '@/theme/relief'
import { useModelConfirmation } from '@/data/model-confirmation'
import { PANEL_TRAVEL } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { radius, spacing } from '@/theme/tokens'
import type { Model } from '@/types/model'

import { ConfirmingModelLabel } from './ConfirmingModelLabel'
import { UsageRing } from './UsageRing'

export const CONTROL = 36

// `busy` keeps the button's shape and colour while its action is under way, the glyph a spinner.
export function RoundButton({ symbol, label, onPress, tone = 'muted', disabled: disabledProp, busy = false }: { symbol: IconName; label: string; onPress: () => void; tone?: 'primary' | 'muted' | 'plain'; disabled?: boolean; busy?: boolean }) {
    const theme = useTheme()
    const disabled = disabledProp || busy
    const lit = tone === 'primary' && (!disabled || busy)
    const background = lit ? theme.primary : tone === 'plain' ? 'transparent' : theme.muted
    const tint = lit ? theme.primaryForeground : disabled ? theme.mutedForeground : theme.foreground
    return (
        <Pressable
            onPress={onPress}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled, busy }}
            hitSlop={6}
            style={({ pressed }) => ({
                width: CONTROL,
                height: CONTROL,
                borderRadius: CONTROL / 2,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: background,
                opacity: pressed && tone !== 'primary' ? 0.6 : 1,
                boxShadow: lit ? ctaRelief[theme.scheme][pressed ? 'pressed' : 'rest'] : undefined,
            })}
        >
            {busy ? <ActivityIndicator size="small" color={tint} /> : <Icon name={symbol} size={tone === 'plain' ? 20 : 15} bold={tone === 'primary'} color={tint} />}
        </Pressable>
    )
}

export const COMMAND_ICONS = { '@': 'users', '/': 'book', '#': 'monitor' } as const

// The + turns into the cross that closes the panel it opened.
function TurningPlus({ open, disabled }: { open: boolean; disabled: boolean }) {
    const theme = useTheme()
    const turn = useDerivedValue(() => withTiming(open ? 1 : 0, PANEL_TRAVEL))
    const style = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.get() * 45}deg` }] }))
    return (
        <Animated.View style={style}>
            <Icon name="plus" size={20} color={disabled ? theme.mutedForeground : theme.foreground} />
        </Animated.View>
    )
}

// Opens the panel of what a message can carry, and closes it.
export function AttachToggle({ panel, disabled = false }: { panel: { shown: boolean; toggle: () => void }; disabled?: boolean }) {
    const t = useTranslations('mobileChat.composer')
    const tCommon = useTranslations('mobileCommon')
    const open = panel.shown && !disabled
    return (
        <Pressable onPress={panel.toggle} disabled={disabled} accessibilityRole="button" accessibilityLabel={open ? tCommon('actions.close') : t('attach')} accessibilityState={{ disabled }} hitSlop={6} style={({ pressed }) => ({ width: CONTROL, height: CONTROL, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}>
            <TurningPlus open={open} disabled={disabled} />
        </Pressable>
    )
}

// `confirmation` names the coworker whose model the chip shows: a pick saved in the model sheet turns
// the chip into "Default for Ava" for a moment.
export function ModelChip({ model, onPress, confirmation }: { model: Model; onPress: () => void; confirmation?: { agentId: string; name: string } }) {
    const t = useTranslations('mobileChat.composer')
    const doneLabel = t('defaultFor', { name: confirmation?.name ?? '' })
    const confirming = useModelConfirmation(confirmation?.agentId, doneLabel)
    const locale = useLocale()
    const { usage } = model
    const usageSummary = usage && formatList(usage.windows.map(window => t('windowUsed', { name: window.name, percent: Math.round(window.usedPercent) })), locale)
    const accessibilityLabel = usageSummary ? t('modelUsageLabel', { model: model.label, usage: usageSummary }) : t('modelLabel', { model: model.label })
    return (
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} hitSlop={6} style={({ pressed }) => ({ height: CONTROL, justifyContent: 'center', flexShrink: 1, opacity: pressed ? 0.6 : 1 })}>
            <ConfirmingModelLabel confirmation={confirming} label={doneLabel} variant="callout" tinted style={{ height: 28, borderRadius: radius.sm, borderCurve: 'continuous', paddingHorizontal: spacing.sm }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
                    {usage ? <UsageRing usage={usage} logo={size => <ProviderLogo provider={model.provider} size={size} />} /> : <ProviderLogo provider={model.provider} size={15} />}
                    <AppText variant="callout" numberOfLines={1} maxFontSizeMultiplier={1.2} style={{ flexShrink: 1 }}>
                        {model.label}
                    </AppText>
                </View>
            </ConfirmingModelLabel>
        </Pressable>
    )
}
