import type { WhatsNewEntry } from '@rerun/contracts'
import { Image } from 'expo-image'
import { View } from 'react-native'

import { useTheme } from '@/theme/theme'
import { radius } from '@/theme/tokens'

type Format = 'banner' | 'portrait'

const RATIO: Record<Format, number> = { banner: 16 / 9, portrait: 5 / 6 }

function sourceOf(entry: WhatsNewEntry, format: Format, dark: boolean): string | null {
    const [light, night] = format === 'portrait' ? [entry.portraitUrl, entry.portraitDarkUrl] : [entry.bannerUrl, entry.bannerDarkUrl]
    return dark ? (night ?? light) : (light ?? night)
}

// The visual the web's What's new shows, in the theme of the app: the banner, or the dialog's portrait.
export function WhatsNewVisual({ entry, format, rounded = true }: { entry: WhatsNewEntry; format: Format; rounded?: boolean }) {
    const theme = useTheme()
    const source = sourceOf(entry, format, theme.scheme === 'dark') ?? sourceOf(entry, 'banner', theme.scheme === 'dark')
    if (!source) return null
    return (
        <View style={{ aspectRatio: RATIO[format], overflow: 'hidden', borderRadius: rounded ? radius.md : 0, borderCurve: 'continuous', backgroundColor: theme.muted }}>
            <Image source={source} contentFit="cover" transition={160} style={{ flex: 1 }} accessible={!!entry.imageAlt} accessibilityLabel={entry.imageAlt ?? undefined} accessibilityIgnoresInvertColors />
        </View>
    )
}
