import type { VoiceMessage } from '@rerun/contracts'
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio'
import { useEffect, useState } from 'react'

import { cachedFile, ownedFileUrl, type FileOwner } from '@/api/files'
import { useCaller } from '@/auth/useCaller'
import { claimSound, releaseSound } from '@/lib/one-sound'

// A recording made in Chrome is WebM, which the iOS player does not read: the bubble still shows its
// shape and length, with play turned off.
const playableOnIos = (src: string) => !src.toLowerCase().endsWith('.webm')

export type VoicePlayback = {
    /** False for a WebM recording, which iOS cannot play. */
    readable: boolean
    playable: boolean
    loaded: boolean
    loading: boolean
    playing: boolean
    elapsedMs: number
    /** 0 to 1 through the recording. */
    progress: number
    toggle: () => void
    seekAt: (ratio: number) => void
}

/**
 * Plays a voice message, held above the bubble so what sits under it (the transcript) follows the
 * same clock. The audio is fetched only on the first play, so opening a long conversation does not
 * pull every recording in it.
 */
export function useVoicePlayback(voice: VoiceMessage, owner: FileOwner | null): VoicePlayback {
    const caller = useCaller()
    const player = useAudioPlayer(null, { updateInterval: 100 })
    const status = useAudioPlayerStatus(player)
    const [loaded, setLoaded] = useState(false)
    const [loading, setLoading] = useState(false)
    const readable = playableOnIos(voice.src)
    const playable = Boolean(owner && caller) && readable

    useEffect(() => {
        if (!status.didJustFinish) return
        player.pause()
        void player.seekTo(0)
    }, [status.didJustFinish, player])

    useEffect(() => () => releaseSound(player), [player])

    const toggle = async () => {
        if (status.playing) {
            player.pause()
            return
        }
        if (!loaded) {
            if (!owner || !caller) return
            setLoading(true)
            try {
                const uri = await cachedFile(caller, ownedFileUrl(owner, voice.src), voice.src.split('/').pop() ?? 'voice.m4a')
                player.replace({ uri })
                setLoaded(true)
            } catch {
                return
            } finally {
                setLoading(false)
            }
        }
        await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false })
        claimSound(player)
        player.play()
    }

    const seekAt = (ratio: number) => {
        if (!loaded || voice.durationMs <= 0) return
        void player.seekTo((Math.min(1, Math.max(0, ratio)) * voice.durationMs) / 1000)
    }

    const elapsedMs = loaded ? status.currentTime * 1000 : 0
    return {
        readable,
        playable,
        loaded,
        loading,
        playing: status.playing,
        elapsedMs,
        progress: voice.durationMs > 0 ? Math.min(1, elapsedMs / voice.durationMs) : 0,
        toggle: () => void toggle(),
        seekAt,
    }
}
