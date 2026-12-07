import { ROW_FILE_STATUSES } from '@rerun/contracts'
import type { BadgeTone } from '@rerun/ui/primitives'

export const ATTACHMENT_STATUSES = ROW_FILE_STATUSES
export type AttachmentStatus = (typeof ATTACHMENT_STATUSES)[number]

export type AttachmentKind = 'video' | 'image' | 'pdf'

export const ATTACHMENT_ACCEPT = 'video/*,image/*,application/pdf'

export const ATTACHMENT_STATUS_TONES: Record<AttachmentStatus, BadgeTone> = {
    requested: 'orange',
    received: 'cyan',
    verified: 'green',
}

export type AttachmentFile = {
    name: string
    size: number
    kind: AttachmentKind
    url: string
    /** A frame of a video, or the photo itself scaled down. */
    thumbnailUrl?: string
    uploadedBy: string
    uploadedAt: string
    /** 0 to 1 while the bytes are still on their way. */
    progress?: number
}

/** One piece a row expects: asked for by name, then filled with a file, then checked by someone. */
export type RowAttachment = {
    id: string
    label: string
    status: AttachmentStatus
    file?: AttachmentFile
}

export type RowAttachmentsProps = {
    attachments: readonly RowAttachment[]
    /** While the pieces of the row are read: skeleton lines instead of an empty list. */
    loading?: boolean
    /** Without `requestId` the files are new pieces of their own, received at once. */
    onUpload: (files: File[], requestId?: string) => void
    onStatusChange: (id: string, status: AttachmentStatus) => void
    onRemove: (id: string) => void
    /** Asks the members for a piece, by name. */
    onRequest: (label: string) => void
    className?: string
}

/** A file the hub is still sending: only these carry a progress, even at 100% while the machine finishes. */
export function isUploading(attachment: RowAttachment): boolean {
    return attachment.file?.progress !== undefined
}

/** A screen recording, a photo or a PDF: what a dropped file must be, since a drop skips the picker's filter. */
export function isAttachable(file: { name: string; type?: string }): boolean {
    return /^(video|image)\//.test(file.type ?? '') || file.type === 'application/pdf' || /\.(mp4|mov|webm|m4v|png|jpe?g|gif|webp|heic|avif|pdf)$/i.test(file.name)
}

export function attachmentKind(file: { name: string; type?: string }): AttachmentKind {
    if (file.type?.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(file.name)) return 'video'
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) return 'pdf'
    return 'image'
}
