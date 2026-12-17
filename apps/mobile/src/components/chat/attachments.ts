import { MAX_UPLOAD_FILE_BYTES } from '@rerun/contracts'
import type { FileUIPart } from 'ai'
import type { ImagePickerAsset } from 'expo-image-picker'

import { ApiError, type Caller } from '@/api/client'
import { uploadChatFile } from '@/api/uploads'
import { translatorFor } from '@/i18n/translator'

export const MAX_ATTACHMENTS = 5

// A photo, a pasted screenshot or any file picked from the phone, still on the phone until sent.
export type ComposerAttachment = { uri: string; name: string; mimeType: string; size?: number }

export const isImage = (attachment: { mimeType: string }) => attachment.mimeType.startsWith('image/')

export function imageAttachment(uri: string, index: number): ComposerAttachment {
    return { uri, name: uri.split('/').pop() || `photo-${index + 1}.jpg`, mimeType: 'image/jpeg' }
}

// What the gallery handed over: a photo comes back a JPEG, a video keeps its own name and type.
export function libraryAttachment(asset: Pick<ImagePickerAsset, 'uri' | 'type' | 'mimeType' | 'fileName' | 'fileSize'>, index: number): ComposerAttachment {
    if (asset.type !== 'video') return { ...imageAttachment(asset.uri, index), size: asset.fileSize }
    return { uri: asset.uri, name: asset.fileName || asset.uri.split('/').pop() || `video-${index + 1}.mp4`, mimeType: asset.mimeType ?? 'video/mp4', size: asset.fileSize }
}

// What fits next to the attachments already there: the room left, and nothing over the upload limit.
// `tooBig` and `noRoom` name what was left out, for the composer to say so.
export function fitAttachments(current: ComposerAttachment[], added: ComposerAttachment[]): { attachments: ComposerAttachment[]; tooBig: ComposerAttachment[]; noRoom: ComposerAttachment[] } {
    const tooBig = added.filter(attachment => (attachment.size ?? 0) > MAX_UPLOAD_FILE_BYTES)
    const fitting = added.filter(attachment => !tooBig.includes(attachment) && !current.some(existing => existing.uri === attachment.uri))
    const room = Math.max(0, MAX_ATTACHMENTS - current.length)
    return { attachments: [...current, ...fitting.slice(0, room)], tooBig, noRoom: fitting.slice(room) }
}

// A proxy that stopped reading the body answers 499 or 408: the bytes did not all arrive.
const CUT_WHILE_SENDING = new Set([408, 499])

// Why the files did not go: what the server answered (too large, the machine updating or out of reach,
// a status when a proxy answered without words), the dropped connection when nothing came back.
export function attachFailureMessage(error: unknown): string {
    if (error instanceof ApiError && !CUT_WHILE_SENDING.has(error.status)) return error.message
    return translatorFor('mobileChat')('pane.attachConnectionLost')
}

// Uploads share one connection to the hub: sent together, big videos starve each other until the phone
// gives up on one of them. One after the other, each has the whole connection.
export async function oneAfterAnother<T, R>(items: readonly T[], run: (item: T) => Promise<R>): Promise<R[]> {
    const results: R[] = []
    for (const item of items) results.push(await run(item))
    return results
}

// The files go to the coworker's folder before the message, which only names their paths. The parts
// stay on the phone, for the bubble to show what was just sent.
export async function uploadAttachments(caller: Caller, agentId: string, attachments: ComposerAttachment[]): Promise<{ paths: string[]; files: FileUIPart[] }> {
    const paths = await oneAfterAnother(attachments, attachment => uploadChatFile(caller, agentId, attachment.uri, attachment.name))
    const files = attachments.map(attachment => ({ type: 'file' as const, mediaType: attachment.mimeType, filename: attachment.name, url: attachment.uri }))
    return { paths, files }
}
