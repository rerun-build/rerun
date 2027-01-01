'use client'

import { FileContentThumb } from '@/components/files/FileContentThumb'
import { filePreviewKind, fileTypeIcon } from '@/lib/files/preview'
import { FileIcon, type LucideIcon } from '@/lib/icons'
import type { FileUIPart } from 'ai'

type PendingFileThumbProps = {
    file: FileUIPart
    iconClassName?: string
}

/** What fills the small square of a file about to be sent: its picture, its first frame, its first lines, or the icon of its type. The parent holds the size and clips it. */
export function PendingFileThumb({ file, iconClassName = 'size-4' }: PendingFileThumbProps) {
    const name = file.filename ?? ''
    const src = file.url || null
    if (src && file.mediaType?.startsWith('image/')) return <img src={src} alt={name} className="size-full object-cover" />
    if (src && filePreviewKind(name) === 'video') return <video src={`${src}#t=0.1`} preload="metadata" muted playsInline className="size-full object-cover" />
    return <FileContentThumb src={src} name={name} fallback={<TypeIcon icon={fileTypeIcon(name) ?? FileIcon} className={iconClassName} />} />
}

function TypeIcon({ icon: Glyph, className }: { icon: LucideIcon; className: string }) {
    return (
        <span className="grid size-full place-items-center">
            <Glyph className={className} />
        </span>
    )
}
