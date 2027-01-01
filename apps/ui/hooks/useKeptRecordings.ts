'use client'

import { useCallback, useMemo, useSyncExternalStore } from 'react'

import type { VoiceDraft } from '@/components/chat/voice-draft/voice-draft'
import { useOnline } from '@/hooks/useOnline'
import { dropKeptRecordings, keptAudioUrl, keptRecordings, noKeptRecordings, subscribeKeptRecordings, type KeptRecording } from '@/lib/voice/kept-recordings'
import { useSession } from '@/supabase/session/SessionProvider'

export type KeptVoiceDraft = VoiceDraft & { id: string }

export const discardKeptRecording = (id: string) => void dropKeptRecordings(recording => recording.id === id)

/** The recordings of the person in this workspace, and how one shows while it waits. */
export function useKeptRecordings() {
    const online = useOnline()
    const { user, workspace } = useSession()
    const userId = user?.id ?? ''
    const workspaceId = workspace?.id ?? 0
    const { kept, sending, inThread, read } = useSyncExternalStore(subscribeKeptRecordings, keptRecordings, noKeptRecordings)
    const mine = useMemo(() => kept.filter(recording => recording.userId === userId && recording.workspaceId === workspaceId), [kept, userId, workspaceId])
    const draftOf = useCallback(
        (recording: KeptRecording): KeptVoiceDraft => ({
            id: recording.id,
            audioUrl: keptAudioUrl(recording),
            durationMs: recording.durationMs,
            peaks: [...recording.peaks],
            state: sending.has(recording.id) ? 'sending' : online ? 'ready' : 'offline',
        }),
        [sending, online]
    )
    return { userId, workspaceId, mine, inThread, read, draftOf }
}
