import { useColorScheme } from 'react-native'

import { palette, type ColorScheme, type Palette } from '@/theme/tokens'

export function useColorSchemeName(): ColorScheme {
    return useColorScheme() === 'dark' ? 'dark' : 'light'
}

export function useTheme(): Palette & { scheme: ColorScheme } {
    const scheme = useColorSchemeName()
    return { ...palette[scheme], scheme }
}
