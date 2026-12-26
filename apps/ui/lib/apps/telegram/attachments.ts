import { reportBestEffortFailure, type AiRegion } from '@rerun/contracts'
import { copyToFiles, type FileCopyTarget } from '@/lib/apps/attachment-tool'
import { attachmentExtension, audioFormatOf, safeFileName, transcribeStream, type Transcription } from '@/lib/apps/attachments'
import { TELEGRAM_DOWNLOAD_MAX_BYTES, downloadFile } from './client'
import type { TelegramFileRef, TelegramMessage } from './events'

// What a Telegram message carries besides its text, made readable before the coworker wakes: a voice
// note or an audio file transcribed, every file copied into the coworker's files.

// A voice note of a few minutes transcribes in well under this; past it the coworker wakes with the
// file and without the words.
const TELEGRAM_TRANSCRIBE_BUDGET_MS = 45_000

type Attachment = { kind: 'voice' | 'audio' | 'photo' | 'document' | 'video'; file: TelegramFileRef; name: string; mimeType: string | null }

function attachmentOf(message: TelegramMessage): Attachment | null {
    const id = message.message_id
    if (message.voice) return { kind: 'voice', file: message.voice, mimeType: message.voice.mime_type ?? 'audio/ogg', name: `voice-${id}.ogg` }
    if (message.audio) return { kind: 'audio', file: message.audio, mimeType: message.audio.mime_type ?? null, name: safeFileName(message.audio.file_name, `audio-${id}`, attachmentExtension(message.audio.mime_type, message.audio.file_name)) }
    // Telegram sends a photo in several sizes, the largest last.
    const photo = message.photo?.at(-1)
    if (photo) return { kind: 'photo', file: photo, mimeType: 'image/jpeg', name: `photo-${id}.jpg` }
    if (message.document) return { kind: 'document', file: message.document, mimeType: message.document.mime_type ?? null, name: safeFileName(message.document.file_name, `file-${id}`, attachmentExtension(message.document.mime_type, message.document.file_name)) }
    const video = message.video ?? message.video_note
    if (video) return { kind: 'video', file: video, mimeType: 'video/mp4', name: `video-${id}.mp4` }
    return null
}

function described(attachment: Attachment, outcome: { path?: string; fileError?: string; transcription?: Transcription | null }): string {
    const lines = [`[${attachment.kind}: ${attachment.name}${outcome.path ? `, in your files at ${outcome.path}` : ''}]`]
    if (outcome.fileError) lines.push(`(not copied: ${outcome.fileError})`)
    if (outcome.transcription && 'transcript' in outcome.transcription) lines.push(`Transcript: ${outcome.transcription.transcript}`)
    if (outcome.transcription && 'transcriptError' in outcome.transcription) lines.push(`(not transcribed: ${outcome.transcription.transcriptError})`)
    return lines.join('\n')
}

/**
 * The lines the coworker reads about the message's file, if it has one: where it was copied, and the
 * words of a voice note. Never throws: a file that cannot be fetched is said so, and the coworker
 * still wakes on the text.
 */
export async function readTelegramAttachment(input: { token: string; message: TelegramMessage; target: Omit<FileCopyTarget, 'slug'>; region: AiRegion }): Promise<string[]> {
    const attachment = attachmentOf(input.message)
    if (!attachment) return []
    if ((attachment.file.file_size ?? 0) > TELEGRAM_DOWNLOAD_MAX_BYTES) return [described(attachment, { fileError: 'Telegram does not give a bot files over 20 MB. Ask for a link instead.' })]

    const signal = AbortSignal.timeout(TELEGRAM_TRANSCRIBE_BUDGET_MS)
    let file: Awaited<ReturnType<typeof downloadFile>>
    try {
        file = await downloadFile(input.token, attachment.file.file_id, signal)
    } catch (err) {
        reportBestEffortFailure(err, 'telegram file not fetched')
        return [described(attachment, { fileError: 'The file could not be fetched from Telegram.' })]
    }
    const format = attachment.kind === 'voice' || attachment.kind === 'audio' ? audioFormatOf(attachment.mimeType, attachment.name) : null
    const [toFiles, toTranscript] = format ? file.body.tee() : [file.body, null]
    const [copy, transcription] = await Promise.all([
        copyToFiles({ ...input.target, slug: 'telegram' }, toFiles, attachment.name, file.size),
        toTranscript && format ? transcribeStream(toTranscript, format, signal, input.region) : Promise.resolve(null),
    ])
    return [described(attachment, { ...copy, transcription })]
}
