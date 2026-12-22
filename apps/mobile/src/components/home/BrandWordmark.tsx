import { Image } from 'expo-image'
import { useState } from 'react'

import { logoUrlOf } from '@/components/home/workspace-logos'
import { useWorkspaceWordmark } from '@/data/useBrand'
import { useTheme } from '@/theme/theme'

// The organization's full logo, as high as the row it sits in and as wide as its shape asks, up to
// `maxWidth`. Null when it has none, or when its image does not load: the row then shows the
// workspace's icon and name.
export function useBrandWordmark({ height, maxWidth }: { height: number; maxWidth: number }) {
    const { scheme } = useTheme()
    const url = logoUrlOf(useWorkspaceWordmark(scheme))
    const [broken, setBroken] = useState<string | null>(null)
    const [ratio, setRatio] = useState<number | null>(null)
    if (!url || broken === url) return null
    const width = Math.min(maxWidth, height * (ratio ?? 4))
    return (
        <Image
            source={{ uri: url }}
            contentFit="contain"
            contentPosition="left"
            accessible={false}
            onLoad={event => setRatio(event.source.width / Math.max(1, event.source.height))}
            onError={() => setBroken(url)}
            style={{ height, width }}
        />
    )
}
