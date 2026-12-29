import { useState, type Ref } from 'react'
import { TextInput, type TextInputInstance, type TextInputProps } from 'react-native'

import { FIELD_HEIGHT, FIELD_RADIUS } from '@/components/auth/PhoneField'
import { fieldOutline } from '@/theme/field'
import { useTheme } from '@/theme/theme'
import { fonts, spacing } from '@/theme/tokens'

type AuthFieldKind = 'email' | 'password' | 'new-password'

// What the keyboard and the password manager are told about each field.
const KINDS: Record<AuthFieldKind, Pick<TextInputProps, 'keyboardType' | 'textContentType' | 'autoComplete' | 'secureTextEntry'>> = {
    email: { keyboardType: 'email-address', textContentType: 'emailAddress', autoComplete: 'email' },
    password: { textContentType: 'password', autoComplete: 'current-password', secureTextEntry: true },
    'new-password': { textContentType: 'newPassword', autoComplete: 'new-password', secureTextEntry: true },
}

type AuthFieldProps = {
    ref?: Ref<TextInputInstance>
    kind: AuthFieldKind
    label: string
    value: string
    onChangeText: (text: string) => void
    placeholder?: string
    invalid?: boolean
    autoFocus?: boolean
    returnKeyType?: TextInputProps['returnKeyType']
    onSubmit?: () => void
}

export function AuthField({ ref, kind, label, value, onChangeText, placeholder, invalid, autoFocus, returnKeyType, onSubmit }: AuthFieldProps) {
    const theme = useTheme()
    const [focused, setFocused] = useState(false)
    return (
        <TextInput
            ref={ref}
            {...KINDS[kind]}
            value={value}
            onChangeText={onChangeText}
            onSubmitEditing={onSubmit}
            placeholder={placeholder}
            placeholderTextColor={theme.mutedForeground}
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus={autoFocus}
            returnKeyType={returnKeyType}
            submitBehavior={returnKeyType === 'next' ? 'submit' : undefined}
            accessibilityLabel={label}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            maxFontSizeMultiplier={1.3}
            style={{ height: FIELD_HEIGHT, paddingHorizontal: spacing.lg, borderRadius: FIELD_RADIUS, borderCurve: 'continuous', ...fieldOutline(theme, { focused, invalid }), backgroundColor: theme.card, fontFamily: fonts.regular, fontSize: 17, color: theme.foreground }}
        />
    )
}
