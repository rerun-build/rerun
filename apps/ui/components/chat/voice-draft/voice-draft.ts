/** `offline`: no network, Send waits. `ready`: one press away. `sending`: on its way out. */
export type VoiceDraftState = 'offline' | 'ready' | 'sending'

/** A recording that could not leave, kept on this device until the person sends it or throws it away. */
export type VoiceDraft = {
    audioUrl: string
    durationMs: number
    peaks: number[]
    state: VoiceDraftState
}

export type VoiceDraftProps = {
    draft: VoiceDraft
    /** Absent while something else has to be answered first: it can still be heard or thrown away. */
    onSend?: () => void
    onDiscard: () => void
}
