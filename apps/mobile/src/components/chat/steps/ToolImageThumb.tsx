import { Image } from 'expo-image'
import { useState, type ReactNode } from 'react'
import { Pressable, StyleSheet } from 'react-native'
import { useTranslations } from 'use-intl'

import { fileHeadersFor } from '@/api/files'
import { useCaller } from '@/components/chat/cards/CardParts'
import { openViewer } from '@/components/viewer/viewer-store'
import { useTheme } from '@/theme/theme'

/** The web's `ToolImageThumb`: the picture a step looked at, small, which opens full screen on a tap; the tool's icon when it cannot be shown. */
export function ToolImageThumb({ url, name, fallback }: { url: string; name: string; fallback: ReactNode }) {
    const t = useTranslations('mobileChat.messages')
    const theme = useTheme()
    const caller = useCaller()
    const [broken, setBroken] = useState(false)
    if (broken) return fallback
    return (
        <Pressable
            onPress={() => openViewer([{ url, name, image: true }])}
            hitSlop={6}
            accessibilityRole="imagebutton"
            accessibilityLabel={t('open', { name })}
            style={({ pressed }) => ({ width: 32, height: 20, borderRadius: 5, overflow: 'hidden', borderWidth: StyleSheet.hairlineWidth, borderColor: theme.border, backgroundColor: theme.muted, opacity: pressed ? 0.85 : 1 })}
        >
            <Image source={{ uri: url, headers: fileHeadersFor(caller, url) }} contentFit="cover" contentPosition="top" onError={() => setBroken(true)} style={{ width: '100%', height: '100%' }} />
        </Pressable>
    )
}
