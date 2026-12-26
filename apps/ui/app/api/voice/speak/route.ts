import { requireWorkspaceId } from '@/app/api/_auth/ownership'
import { SPEAK_CONTEXT_CHARS, SpeechFailure, speechAvailable, speechStream, withSpeechSlot } from '@/lib/ai/speak'
import { callTokenValid } from '@/lib/voice/call-token'
import { callSpeechLanguage, callVoiceById, speakQuerySchema } from '@rerun/contracts'

export const runtime = 'nodejs'

// The phone's player asks each sentence twice (a `Range: bytes=0-1` probe, then the read): both get
// one generation, fanned out as it streams, so a sentence is paid for once.
type Clip = { chunks: Uint8Array[]; done: boolean; failed: boolean; waiters: (() => void)[] }
const CLIP_KEEP_MS = 30_000
// A generation holds one of the hub's few places at ElevenLabs while it streams: one that hangs lets it
// go well before undici's 300 s, and far later than any sentence takes.
const SPEECH_TIMEOUT_MS = 20_000
const clips = new Map<string, Clip>()

function forget(key: string, clip: Clip): void {
    if (clips.get(key) === clip) clips.delete(key)
}

async function callerAllowed(token: string | undefined): Promise<boolean> {
    if (callTokenValid(token)) return true
    try {
        await requireWorkspaceId()
        return true
    } catch {
        return false
    }
}

export async function GET(request: Request) {
    const parsed = speakQuerySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams))
    if (!(await callerAllowed(parsed.data?.token))) return Response.json({ error: 'Unauthorized' }, { status: 401 })
    if (!parsed.success) return Response.json({ error: 'Missing or too long text' }, { status: 400 })
    const { text, lang, prev } = parsed.data
    const voice = callVoiceById(parsed.data.voice)
    if (!voice) return Response.json({ error: 'Unknown voice' }, { status: 400 })
    if (!speechAvailable()) return Response.json({ error: 'No voice on this server' }, { status: 501 })

    const language = callSpeechLanguage(lang)
    const previous = prev?.slice(-SPEAK_CONTEXT_CHARS) || null
    const key = [voice.id, language, previous ?? '', text].join('|')
    let clip = clips.get(key)
    if (!clip) {
        const fresh = generate(key, text, voice, language, previous)
        clips.set(key, fresh)
        setTimeout(() => forget(key, fresh), CLIP_KEEP_MS).unref?.()
        clip = fresh
    }
    const shared = clip
    const body = new ReadableStream<Uint8Array>({
        async start(controller) {
            let sent = 0
            for (;;) {
                while (sent < shared.chunks.length) controller.enqueue(shared.chunks[sent++]!)
                if (shared.failed) return controller.error(new Error('Speech failed'))
                if (shared.done) return controller.close()
                await new Promise<void>(resolve => shared.waiters.push(resolve))
            }
        },
    })
    return new Response(body, { headers: { 'Content-Type': 'audio/mpeg', 'Cache-Control': 'no-store' } })
}

function generate(key: string, text: string, voice: NonNullable<ReturnType<typeof callVoiceById>>, language: string, previous: string | null): Clip {
    const clip: Clip = { chunks: [], done: false, failed: false, waiters: [] }
    const wake = () => clip.waiters.splice(0).forEach(resolve => resolve())
    void (async () => {
        try {
            await withSpeechSlot(async () => {
                const reader = (await speechStream(text, voice, language, previous, AbortSignal.timeout(SPEECH_TIMEOUT_MS))).getReader()
                for (;;) {
                    const { done, value } = await reader.read()
                    if (done) break
                    clip.chunks.push(value)
                    wake()
                }
            })
        } catch (err) {
            console.warn('[voice] speech failed', err instanceof Error ? err.message : err)
            clip.failed = true
            // The player asks again for a sentence that failed: after a passing failure it gets a new
            // generation; a refusal ElevenLabs would repeat stays kept, so the asking again costs nothing.
            if (!(err instanceof SpeechFailure && err.lasting)) forget(key, clip)
        }
        clip.done = true
        wake()
    })()
    return clip
}
