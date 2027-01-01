import { Image } from 'expo-image'
import type { VideoThumbnail } from 'expo-video'
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated from 'react-native-reanimated'

import { fileHeadersFor, isHubFileUrl } from '@/api/files'
import { useCaller } from '@/auth/useCaller'
import { Icon } from '@/components/ui/Icon'
import { Skeleton } from '@/components/ui/Skeleton'
import { loadVideoPoster } from '@/lib/video-poster'
import { FADE_IN } from '@/theme/motion'
import { useTheme } from '@/theme/theme'
import { radius } from '@/theme/tokens'

const RETRY_AFTER_MS = 10_000

/** The first frame of a video in a small square, with a play mark; the icon of a file when the phone cannot read it. */
export function VideoThumb({ url, size }: { url: string; size: number }) {
    const theme = useTheme()
    const caller = useCaller()
    const [read, setRead] = useState<{ url: string; poster: VideoThumbnail | null } | null>(null)
    const signedIn = caller !== null || !isHubFileUrl(url)

    useEffect(() => {
        if (!signedIn) return
        let cancelled = false
        let retry: ReturnType<typeof setTimeout> | undefined
        const load = () => loadVideoPoster(url, fileHeadersFor(caller, url))
        const show = (poster: VideoThumbnail | null) => !cancelled && setRead({ url, poster })
        void load().then(poster => {
            show(poster)
            if (!poster && !cancelled) retry = setTimeout(() => void load().then(show), RETRY_AFTER_MS)
        })
        return () => {
            cancelled = true
            clearTimeout(retry)
        }
    }, [url, caller, signedIn])

    const current = read?.url === url ? read : null
    return (
        <View style={{ width: size, height: size, borderRadius: radius.sm, borderCurve: 'continuous', overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: theme.muted }}>
            {!current ? (
                <Skeleton style={StyleSheet.absoluteFill} />
            ) : current.poster ? (
                <Animated.View entering={FADE_IN} style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
                    <Image source={current.poster} contentFit="cover" style={StyleSheet.absoluteFill} />
                    <View style={{ width: size * 0.5, height: size * 0.5, borderRadius: size, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.9)' }}>
                        <Icon name="play-fill" size={size * 0.22} color="#000000" />
                    </View>
                </Animated.View>
            ) : (
                <Icon name="file-text" size={16} color={theme.mutedForeground} />
            )}
        </View>
    )
}
