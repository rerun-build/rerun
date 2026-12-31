import { callVoiceFor, callVoicesFor, PHONE_VOICE_ID, type CallVoice } from '@rerun/contracts'
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio'
import * as Speech from 'expo-speech'
import { useEffect, useRef } from 'react'
import { useLocale, useTranslations } from 'use-intl'

import { speechSource } from '@/api/call'
import { useAuth } from '@/auth/AuthProvider'
import { changeCallPrefs, useCallPrefs } from '@/call/call-prefs'
import { CLIP_STALL_MS } from '@/call/speaker'
import { SettingsSheet } from '@/components/settings/SettingsSheet'
import { Card, CheckRow, Separator } from '@/components/ui/GroupedList'

// The voice a coworker answers calls with, among the ones of the app's language. A tap picks it and
// lets it be heard.
export function VoiceScreen() {
    const t = useTranslations('mobileSettings.voice')
    const locale = useLocale()
    const { session, me } = useAuth()
    const prefs = useCallPrefs()
    const voices = callVoicesFor(locale)
    const chosen = callVoiceFor(locale, prefs.voices[locale])
    const playing = useRef<AudioPlayer | null>(null)
    const stall = useRef<ReturnType<typeof setTimeout> | null>(null)

    const quiet = () => {
        if (stall.current) clearTimeout(stall.current)
        stall.current = null
        playing.current?.remove()
        playing.current = null
        Speech.stop().catch(() => {})
    }

    useEffect(() => quiet, [])

    const hear = async (voice: CallVoice | null) => {
        quiet()
        await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false }).catch(() => {})
        const onPhone = () => Speech.speak(t('previewPhone'), { language: locale })
        if (!voice || !session || !me) return onPhone()
        const player = createAudioPlayer(speechSource({ accessToken: session.access_token, workspaceId: me.workspace.id }, { token: null, speech: true }, voice, locale, t('preview', { name: voice.name }), null, 'preview'))
        playing.current = player
        // A hub without a voice of its own never plays the clip: the phone's voice, the one its calls use.
        stall.current = setTimeout(() => {
            if (playing.current !== player) return
            quiet()
            onPhone()
        }, CLIP_STALL_MS)
        const started = player.addListener('playbackStatusUpdate', update => {
            if (!update.playing) return
            started.remove()
            if (stall.current) clearTimeout(stall.current)
            stall.current = null
        })
        player.play()
    }

    const pick = (voice: CallVoice | null) => {
        changeCallPrefs(current => ({ ...current, voices: { ...current.voices, [locale]: voice?.id ?? PHONE_VOICE_ID } }))
        void hear(voice)
    }

    return (
        <SettingsSheet title={t('title')}>
            <Card>
                {voices.map(voice => (
                    <CheckRow key={voice.id} testID={`voice-${voice.id}`} label={voice.name} detail={t(`styles.${voice.style}`)} checked={chosen?.id === voice.id} onPress={() => pick(voice)} />
                ))}
                {voices.length > 0 && <Separator />}
                <CheckRow testID="voice-phone" label={t('phone')} checked={chosen === null} onPress={() => pick(null)} />
            </Card>
        </SettingsSheet>
    )
}
