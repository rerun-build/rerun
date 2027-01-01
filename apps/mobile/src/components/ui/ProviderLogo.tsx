import { CLAUDE_ORANGE, GOOGLE_LOGO, OPENCODE_LOGO, PROVIDER_LOGO_PATHS, type Provider } from '@rerun/contracts'
import { Image } from 'expo-image'
import Svg, { Path } from 'react-native-svg'

import { Icon } from '@/components/ui/Icon'
import { useTheme } from '@/theme/theme'

// The marks of the web (packages/ui/src/beams/provider-icons.tsx), from the same paths.
// Rerun is the app icon, Claude, Anthropic and Google
// keep their brand colours, OpenAI, OpenRouter, OpenCode, xAI and Moonshot follow the text colour so they read in both
// themes. The subscription wears the Claude burst, the API keeps the Anthropic wordmark.
const APP_ICON = require('../../../assets/images/icon.png')
// iOS's continuous corner, the share of the side the app icon's own rounding takes.
const ICON_CORNER_SHARE = 0.2237

// `color` repaints the marks that follow the text colour, for a logo sitting on a filled button.
export function ProviderLogo({ provider, size = 16, color }: { provider: Provider; size?: number; color?: string }) {
    const theme = useTheme()
    const ink = color ?? theme.foreground
    if (provider === 'rerun') {
        return <Image source={APP_ICON} style={{ width: size, height: size, borderRadius: size * ICON_CORNER_SHARE }} />
    }
    if (provider === 'claude') {
        return (
            <Svg width={size} height={size} viewBox="0 0 24 24">
                <Path d={PROVIDER_LOGO_PATHS.claude[0]} fill={CLAUDE_ORANGE} />
            </Svg>
        )
    }
    if (provider === 'anthropic') {
        return (
            <Svg width={size} height={size} viewBox="0 0 24 24">
                <Path d={PROVIDER_LOGO_PATHS.anthropic[0]} fill={CLAUDE_ORANGE} />
            </Svg>
        )
    }
    if (provider === 'openrouter') {
        return (
            <Svg width={size} height={size} viewBox="0 0 24 24">
                <Path d={PROVIDER_LOGO_PATHS.openrouter[0]} fill={ink} />
            </Svg>
        )
    }
    if (provider === 'opencode') {
        return (
            <Svg width={size} height={size} viewBox={OPENCODE_LOGO.viewBox}>
                <Path d={OPENCODE_LOGO.core} fill={ink} opacity={OPENCODE_LOGO.coreOpacity} />
                <Path fillRule="evenodd" clipRule="evenodd" d={OPENCODE_LOGO.frame} fill={ink} />
            </Svg>
        )
    }
    if (provider === 'antigravity') {
        return (
            <Svg width={size} height={size} viewBox="0 0 24 24">
                <Path d={PROVIDER_LOGO_PATHS.gemini[0]} fill={ink} />
            </Svg>
        )
    }
    if (provider === 'azure' || provider === 'microsoft') {
        return (
            <Svg width={size} height={size} viewBox="0 0 24 24">
                {PROVIDER_LOGO_PATHS[provider].map(d => (
                    <Path key={d} d={d} fill={ink} fillRule="evenodd" />
                ))}
            </Svg>
        )
    }
    if (provider === 'grok') {
        return (
            <Svg width={size} height={size} viewBox="0 0 24 24">
                <Path d={PROVIDER_LOGO_PATHS.grok[0]} fill={ink} fillRule="evenodd" />
            </Svg>
        )
    }
    if (provider === 'kimi') {
        return (
            <Svg width={size} height={size} viewBox="0 0 24 24">
                <Path d={PROVIDER_LOGO_PATHS.moonshot[0]} fill={ink} />
            </Svg>
        )
    }
    // A custom endpoint has no brand of its own: the server glyph, as on the web.
    if (provider === 'custom') return <Icon name="server" size={size} color={ink} />
    if (provider === 'codex' || provider === 'openai') {
        return (
            <Svg width={size} height={size} viewBox="0 0 24 24">
                <Path d={PROVIDER_LOGO_PATHS.openai[0]} fill={ink} />
            </Svg>
        )
    }
    return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
            {GOOGLE_LOGO.map(({ fill, d }) => (
                <Path key={fill} fill={fill} d={d} />
            ))}
        </Svg>
    )
}
