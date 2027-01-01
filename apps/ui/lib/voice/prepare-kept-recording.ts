import { CHAT_ATTACHMENTS_DIR, prepareVoiceDraft, VOICE_DRAFT_PATIENCE_MS } from '@rerun/contracts'

import type { UploadTarget } from '@/lib/files/upload-url'
import { transcribeVoiceRecording, uploadVoiceRecording } from '@/lib/voice/client'
import { keptRecording, updateKeptRecording } from '@/lib/voice/kept-recordings'

function untilTheNetworkGives() {
    const controller = new AbortController()
    const giveUp = () => controller.abort()
    const timer = setTimeout(giveUp, VOICE_DRAFT_PATIENCE_MS)
    window.addEventListener('offline', giveUp)
    return {
        signal: controller.signal,
        release: () => {
            clearTimeout(timer)
            window.removeEventListener('offline', giveUp)
        },
    }
}

/** The message a kept recording leaves as, once the network gave what was missing of it (`prepareVoiceDraft`). */
export async function prepareKeptRecording(id: string, target: UploadTarget): Promise<string | null> {
    const recording = keptRecording(id)
    if (!recording) return null
    const { blob, format } = recording
    const { signal, release } = untilTheNetworkGives()
    try {
        return await prepareVoiceDraft({
            read: () => keptRecording(id),
            keep: change => updateKeptRecording(id, change),
            upload: () => uploadVoiceRecording({ target, dir: CHAT_ATTACHMENTS_DIR, name: `${id}-voice.${format.extension}`, blob, signal }),
            transcribe: () => transcribeVoiceRecording(blob, format.transcriptionFormat, { signal }),
        })
    } finally {
        release()
    }
}
