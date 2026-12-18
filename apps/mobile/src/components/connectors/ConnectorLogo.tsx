import { brandIconToneFromUrl } from '@rerun/contracts'
import { Image } from 'expo-image'
import { StyleSheet, View } from 'react-native'

import { AppText } from '@/components/ui/AppText'
import { GlassStatus } from '@/components/ui/GlassStatus'
import { hubAssetUrl } from '@/lib/hub-asset'
import { useTheme } from '@/theme/theme'

// An app's logo on a white tile in both themes: the logos are drawn for a light ground. A white mark
// (`tone=light`) gets a dark tile instead. `badge` marks an entry that lost its sign-in, or one just connected.
export function ConnectorLogo({ app, size = 40, badge }: { app: { name: string; icon: string | null }; size?: number; badge?: 'success' | 'failed' }) {
    const theme = useTheme()
    const uri = hubAssetUrl(app.icon)
    const corner = size >= 56 ? 16 : size >= 40 ? 11 : 8
    const whiteMark = uri !== null && brandIconToneFromUrl(uri) === 'light'
    return (
        <View style={{ width: size, height: size }}>
            <View style={{ width: size, height: size, borderRadius: corner, borderCurve: 'continuous', backgroundColor: whiteMark ? '#171717' : '#ffffff', borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                {uri ? (
                    <Image source={{ uri }} contentFit="contain" style={{ width: Math.round(size * 0.62), height: Math.round(size * 0.62) }} />
                ) : (
                    <AppText variant="headline" maxFontSizeMultiplier={1} style={{ color: '#525252' }}>
                        {app.name.charAt(0)}
                    </AppText>
                )}
            </View>
            {badge && (
                <View style={{ position: 'absolute', right: -4, bottom: -4 }}>
                    <GlassStatus size="xs" tone={badge === 'failed' ? 'destructive' : 'brand'} glyph={badge === 'failed' ? 'cross' : 'check'} />
                </View>
            )}
        </View>
    )
}
