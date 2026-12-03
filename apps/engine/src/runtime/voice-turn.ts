import { appendAttachmentsRef, buildAttachmentsRef, parseAttachments, parseVoiceMessage } from '@rerun/contracts'
import type { ModelMessage } from 'ai'
import { rewriteUserWords } from './message-authors.js'

// A voice message is stored as its transcript followed by a <voice> marker the bubble reads to play
// the recording. Sent as it is, the marker reads to the model like an audio file still to be heard,
// and coworkers installed ffmpeg and whisper to transcribe it again (RER-708). The model gets the
// marker as prose instead; the stored row keeps it, and the history replays the same bytes.
function voiceNote(transcript: string, src: string): string {
    return transcript
        ? `[Voice message: the text above is already its transcript. Work from it; open the recording (${src}) only if the user asks about the audio itself, such as its tone or a word that seems mistranscribed.]`
        : `[Voice message with no transcript: the recording is ${src}.]`
}

export function voiceTextForModel(text: string): string {
    const attachments = parseAttachments(text)
    const voice = parseVoiceMessage(attachments?.text ?? text)
    if (!voice) return text
    const note = voiceNote(voice.transcript, voice.src)
    const spoken = voice.transcript ? `${voice.transcript}\n\n${note}` : note
    return attachments ? appendAttachmentsRef(spoken, buildAttachmentsRef(attachments.paths)) : spoken
}

export function voiceMessageForModel(message: ModelMessage): ModelMessage {
    return rewriteUserWords(message, voiceTextForModel)
}
