import { MAX_UPLOAD_FILE_BYTES } from '@rerun/contracts'
import type { FileUIPart } from 'ai'
import type { ImagePickerAsset } from 'expo-image-picker'
import { Alert } from 'react-native'

import { ApiError } from '@/api/client'
import { readGalleryItem, type GalleryItem } from '@/chat/attach-gallery'
import { translatorFor } from '@/i18n/translator'

export const MAX_ATTACHMENTS = 5

// A photo, a pasted screenshot or any file picked from the phone, still on the phone until sent.
// `id` for an item of the gallery drawn in the chat: attached at once, its `uri` comes once the phone has
// read it. `loading` until it is on the machine.
export type ComposerAttachment = { id?: string; uri: string; previewUri?: string; name: string; mimeType: string; size?: number; durationSeconds?: number; loading?: boolean }

export const attachmentKey = (attachment: ComposerAttachment) => attachment.id ?? attachment.uri

export const isImage = (attachment: { mimeType: string }) => attachment.mimeType.startsWith('image/')

export function imageAttachment(uri: string, index: number): ComposerAttachment {
    return { uri, name: uri.split('/').pop() || `photo-${index + 1}.jpg`, mimeType: 'image/jpeg' }
}

export function galleryAttachment({ id, video }: GalleryItem): ComposerAttachment {
    return { id, uri: '', name: '', mimeType: video ? 'video/mp4' : 'image/jpeg', loading: true }
}

// The same attachment with its file, once the phone has it: iCloud may still hold it.
export async function readAttachment(attachment: ComposerAttachment): Promise<ComposerAttachment> {
    return attachment.id && !attachment.uri ? { ...attachment, ...(await readGalleryItem(attachment.id)) } : attachment
}

export const isTooLarge = (attachment: ComposerAttachment) => (attachment.size ?? 0) > MAX_UPLOAD_FILE_BYTES

// What the gallery handed over: a photo comes back a JPEG, a video keeps its own name and type.
export function libraryAttachment(asset: Pick<ImagePickerAsset, 'uri' | 'type' | 'mimeType' | 'fileName' | 'fileSize'>, index: number): ComposerAttachment {
    if (asset.type !== 'video') return { ...imageAttachment(asset.uri, index), size: asset.fileSize }
    return { uri: asset.uri, name: asset.fileName || asset.uri.split('/').pop() || `video-${index + 1}.mp4`, mimeType: asset.mimeType ?? 'video/mp4', size: asset.fileSize }
}

// What fits next to the attachments already there: the room left, and nothing over the upload limit.
// `tooBig` and `noRoom` name what was left out, for the composer to say so.
export function fitAttachments(current: ComposerAttachment[], added: ComposerAttachment[], max: number = MAX_ATTACHMENTS): { attachments: ComposerAttachment[]; tooBig: ComposerAttachment[]; noRoom: ComposerAttachment[] } {
    const tooBig = added.filter(isTooLarge)
    const fitting = added.filter(attachment => !tooBig.includes(attachment) && !current.some(existing => attachmentKey(existing) === attachmentKey(attachment)))
    const room = Math.max(0, max - current.length)
    return { attachments: [...current, ...fitting.slice(0, room)], tooBig, noRoom: fitting.slice(room) }
}

// `change` null takes the file out of the list.
export function patchAttachment(attachments: ComposerAttachment[], key: string, change: Partial<ComposerAttachment> | null): ComposerAttachment[] {
    if (!attachments.some(attachment => attachmentKey(attachment) === key)) return attachments
    return attachments.flatMap(attachment => (attachmentKey(attachment) !== key ? [attachment] : change ? [{ ...attachment, ...change }] : []))
}

export function warnTooLarge(files: ComposerAttachment[]) {
    const t = translatorFor('mobileChat')
    Alert.alert(t('composer.tooLargeTitle', { count: files.length }), t('composer.tooLargeBody', { files: files.map(file => file.name).join(', '), megabytes: MAX_UPLOAD_FILE_BYTES / 1024 / 1024 }))
}

// A proxy that stopped reading the body answers 499 or 408: the bytes did not all arrive.
const CUT_WHILE_SENDING = new Set([408, 499])

// Why the files did not go: what the server answered (too large, the machine updating or out of reach,
// a status when a proxy answered without words), the dropped connection when nothing came back.
export function attachFailureMessage(error: unknown): string {
    if (error instanceof ApiError && !CUT_WHILE_SENDING.has(error.status)) return error.message
    return translatorFor('mobileChat')('pane.attachConnectionLost')
}

// What the bubble shows of the files it was sent with: they stay on the phone.
export function filePartsOf(attachments: ComposerAttachment[]): FileUIPart[] {
    return attachments.map(attachment => ({ type: 'file' as const, mediaType: attachment.mimeType, filename: attachment.name, url: attachment.uri }))
}
