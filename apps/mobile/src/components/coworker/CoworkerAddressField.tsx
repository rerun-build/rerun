import { COWORKER_ADDRESS_CHECK_DELAY_MS, COWORKER_ADDRESS_RETRY_MS, coworkerAddressStatusOf, typedLocalPart, type CheckCoworkerAddress, type CoworkerAddressStatus } from '@rerun/contracts'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, TextInput, View } from 'react-native'
import Animated, { FadeOut } from 'react-native-reanimated'
import { useTranslations } from 'use-intl'

import { AppText } from '@/components/ui/AppText'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { fieldOutline } from '@/theme/field'
import { FADE_IN, MOTION } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { controlSize, fonts, radius, spacing } from '@/theme/tokens'

const FADE_OUT = FadeOut.duration(MOTION.fast)

// Asked once the typing pauses, and again a moment later when the check did not answer: what came back
// for an older text is never shown for the new one.
export function useAddressAvailability(localPart: string, check: CheckCoworkerAddress): CoworkerAddressStatus {
    const [answer, setAnswer] = useState<{ localPart: string; availability: CoworkerAddressStatus } | null>(null)
    const [attempt, setAttempt] = useState(0)
    useEffect(() => {
        if (!localPart) return
        let live = true
        let retry: ReturnType<typeof setTimeout> | undefined
        const timer = setTimeout(() => {
            check(localPart)
                .catch(() => null)
                .then(answered => {
                    if (!live) return
                    setAnswer({ localPart, availability: coworkerAddressStatusOf(answered) })
                    if (!answered) retry = setTimeout(() => setAttempt(count => count + 1), COWORKER_ADDRESS_RETRY_MS)
                })
        }, COWORKER_ADDRESS_CHECK_DELAY_MS)
        return () => {
            live = false
            clearTimeout(timer)
            clearTimeout(retry)
        }
    }, [localPart, check, attempt])
    if (!localPart) return { status: 'idle' }
    return answer?.localPart === localPart ? answer.availability : { status: 'checking' }
}

// The web's address field on the phone: typed in front of its domain, whether it is free in the field,
// what else is under it when it is taken. Nothing to hover here: that it stays is said under the field
// once it is free.
export function CoworkerAddressField({ value, onChange, domain, availability, disabled, onSubmit }: { value: string; onChange: (localPart: string) => void; domain: string; availability: CoworkerAddressStatus; disabled?: boolean; onSubmit?: () => void }) {
    const theme = useTheme()
    const t = useTranslations('mobileCoworker.create')
    const [focused, setFocused] = useState(false)
    const taken = availability.status === 'taken'
    const statusLabel = { idle: null, checking: t('addressChecking'), available: t('addressAvailable'), taken: t('addressTaken'), failed: t('addressFailed') }[availability.status]
    return (
        <View style={{ gap: spacing.xs }}>
            <AppText variant="footnote" medium>
                {t('emailLabel')}
            </AppText>
            <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: controlSize.md.height, paddingHorizontal: spacing.md, gap: spacing.sm, borderRadius: controlSize.md.radius, borderCurve: 'continuous', ...fieldOutline(theme, { focused, invalid: taken }), backgroundColor: theme.background, opacity: disabled ? 0.5 : 1 }}>
                <TextInput
                    value={value}
                    onChangeText={text => onChange(typedLocalPart(text))}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoComplete="off"
                    keyboardType="email-address"
                    editable={!disabled}
                    returnKeyType={onSubmit ? 'done' : undefined}
                    onSubmitEditing={onSubmit}
                    accessibilityLabel={t('emailLabel')}
                    accessibilityState={{ disabled }}
                    testID="field-coworker-address"
                    onFocus={() => setFocused(true)}
                    onBlur={() => setFocused(false)}
                    style={{ flex: 1, minWidth: 48, paddingVertical: 0, color: theme.foreground, fontFamily: fonts.mono, fontSize: 15 }}
                />
                <AppText variant="callout" tone="muted" numberOfLines={1} style={{ fontFamily: fonts.mono, flexShrink: 1, maxWidth: '55%' }}>
                    @{domain}
                </AppText>
                <View accessible={statusLabel !== null} accessibilityLabel={statusLabel ?? undefined} style={{ width: 16, height: 16, alignItems: 'center', justifyContent: 'center' }}>
                    <Animated.View key={availability.status} entering={FADE_IN} exiting={FADE_OUT}>
                        {availability.status === 'checking' && <ActivityIndicator size="small" color={theme.mutedForeground} />}
                        {availability.status === 'available' && <GlassStatus size="sm" tone="success" animated />}
                        {availability.status === 'taken' && <GlassStatus size="sm" tone="destructive" animated />}
                        {availability.status === 'failed' && <GlassStatus size="sm" tone="warning" animated />}
                    </Animated.View>
                </View>
            </View>
            {availability.status === 'available' && (
                <Animated.View entering={FADE_IN} exiting={FADE_OUT}>
                    <AppText variant="footnote" tone="muted">
                        {t('addressForGood')}
                    </AppText>
                </Animated.View>
            )}
            {taken && availability.suggestions.length > 0 && (
                <Animated.View entering={FADE_IN} exiting={FADE_OUT} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                    {availability.suggestions.map(suggestion => (
                        <Pressable key={suggestion} accessibilityRole="button" accessibilityLabel={t('addressPick', { address: `${suggestion}@${domain}` })} disabled={disabled} onPress={() => onChange(suggestion)} style={({ pressed }) => ({ paddingHorizontal: spacing.md, height: 32, justifyContent: 'center', borderRadius: radius.pill, borderWidth: 1, borderColor: theme.border, backgroundColor: theme.card, opacity: pressed ? 0.7 : 1 })}>
                            <AppText variant="footnote" style={{ fontFamily: fonts.mono }}>
                                {suggestion}
                            </AppText>
                        </Pressable>
                    ))}
                </Animated.View>
            )}
        </View>
    )
}
