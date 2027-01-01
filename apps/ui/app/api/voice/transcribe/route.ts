import { reportBestEffortFailure } from '@rerun/contracts'

import { requireWorkspaceId } from '@/app/api/_auth/ownership'
import { transcribeAudio, transcribeCallTurn } from '@/lib/ai/transcribe'
import { workspaceAiRegion } from '@/lib/workspace/ai-data.server'
import { refusal, refusalOf } from '@/lib/i18n/action-error'
import { TRANSCRIPTION_FORMATS } from '@/lib/voice/recording'

export const runtime = 'nodejs'

// The middleware tees request bodies and truncates them at 10 MB, so anything larger would
// reach us corrupted rather than whole. The composer caps recordings well below this.
const MAX_AUDIO_BYTES = 10 * 1024 * 1024

export async function POST(request: Request) {
    let workspaceId: number
    try {
        workspaceId = await requireWorkspaceId()
    } catch {
        return Response.json({ error: 'Unauthorized', code: 'notAuthenticated' }, { status: 401 })
    }

    const { searchParams } = new URL(request.url)
    const format = searchParams.get('format') ?? ''
    // Only a call names the words to expect.
    const names = searchParams.getAll('name')
    if (!TRANSCRIPTION_FORMATS.has(format)) {
        return Response.json(refusal('unsupportedAudioFormat'), { status: 400 })
    }

    const audio = new Uint8Array(await request.arrayBuffer())
    if (audio.byteLength === 0) return Response.json(refusal('emptyRecording'), { status: 400 })
    if (audio.byteLength > MAX_AUDIO_BYTES) return Response.json(refusal('recordingTooLarge'), { status: 413 })

    try {
        const region = await workspaceAiRegion(workspaceId)
        return Response.json({ text: names.length ? await transcribeCallTurn(audio, format, names, region) : await transcribeAudio(audio, format, undefined, region) })
    } catch (err) {
        reportBestEffortFailure(err, 'voice message not transcribed', { workspaceId, format, bytes: audio.byteLength })
        return Response.json(refusalOf(err, 'transcriptionFailed'), { status: 502 })
    }
}
