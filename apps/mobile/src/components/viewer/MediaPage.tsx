import { useEventListener } from 'expo'
import { useVideoPlayer, VideoView, type VideoSource } from 'expo-video'
import { useEffect } from 'react'

import { claimSound, releaseSound } from '@/lib/one-sound'

// A video or an audio file in the phone's own player, streamed from its address by byte ranges so it
// starts before the whole file has come down. It plays while its page is the one on screen, pausing
// whatever sound the chat was playing, and pauses once swiped away; a file the phone cannot decode
// reports it.
export function MediaPage({ source, active, onError }: { source: VideoSource; active: boolean; onError: () => void }) {
    const player = useVideoPlayer(source)

    useEventListener(player, 'statusChange', ({ status }) => {
        if (status === 'error') onError()
    })

    useEffect(() => {
        if (active) {
            claimSound(player)
            player.play()
        } else {
            player.pause()
        }
    }, [active, player])

    useEffect(() => () => releaseSound(player), [player])

    return <VideoView player={player} nativeControls contentFit="contain" style={{ flex: 1 }} />
}
