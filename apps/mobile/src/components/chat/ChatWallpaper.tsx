import { Image } from 'expo-image'
import { StyleSheet, View } from 'react-native'

import { useChatLook, WALLPAPER_VEIL } from '@/lib/chat-look'
import { useTheme } from '@/theme/theme'

// The photo chosen on the Appearance page, under the messages, the fades and the header, behind a veil of
// the background that keeps the time labels readable on it.
export function ChatWallpaper() {
    const theme = useTheme()
    const uri = useChatLook().look.wallpaper
    if (!uri) return null
    return (
        <View pointerEvents="none" testID="chat-wallpaper" style={StyleSheet.absoluteFill}>
            <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
            <View style={[StyleSheet.absoluteFill, { backgroundColor: theme.background, opacity: WALLPAPER_VEIL }]} />
        </View>
    )
}
