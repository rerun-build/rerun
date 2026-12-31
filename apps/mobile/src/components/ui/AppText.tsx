import { StyleSheet, Text, type StyleProp, type TextProps, type TextStyle } from 'react-native'

import { RIGHT_TO_LEFT } from '@/lib/reading-direction'
import { useTheme } from '@/theme/theme'
import { fonts } from '@/theme/tokens'

const VARIANTS = {
    largeTitle: { fontSize: 30, lineHeight: 36, letterSpacing: -0.6, fontFamily: fonts.medium },
    title: { fontSize: 20, lineHeight: 26, letterSpacing: -0.3, fontFamily: fonts.medium },
    headline: { fontSize: 16, lineHeight: 22, letterSpacing: -0.2, fontFamily: fonts.medium },
    body: { fontSize: 16, lineHeight: 24, letterSpacing: -0.1, fontFamily: fonts.regular },
    callout: { fontSize: 15, lineHeight: 20, letterSpacing: -0.1, fontFamily: fonts.regular },
    footnote: { fontSize: 13, lineHeight: 18, fontFamily: fonts.regular },
    caption: { fontSize: 12, lineHeight: 16, fontFamily: fonts.regular },
} as const

export type TextVariant = keyof typeof VARIANTS

type AppTextProps = TextProps & {
    variant?: TextVariant
    tone?: 'default' | 'muted' | 'warning' | 'destructive'
    medium?: boolean
}

// Android measures joined Arabic letters narrower than it draws them once they are tightened, and cuts the
// end of a label that has room.
function untightened(style: StyleProp<TextStyle>): StyleProp<TextStyle> {
    return (StyleSheet.flatten(style)?.letterSpacing ?? 0) < 0 ? [style, { letterSpacing: 0 }] : style
}

export function AppText({ variant = 'body', tone = 'default', medium, style, ...props }: AppTextProps) {
    const theme = useTheme()
    const color = tone === 'muted' ? theme.mutedForeground : tone === 'warning' ? theme.warning : tone === 'destructive' ? theme.destructive : theme.foreground
    const drawn = [VARIANTS[variant], { color }, medium && { fontFamily: fonts.medium }, style]
    return <Text {...props} style={RIGHT_TO_LEFT ? untightened(drawn) : drawn} />
}
