'use client'

import { FileContentThumb } from '@/components/files/FileContentThumb'
import { Icon } from '@/components/ui/icon'
import { filePreviewKind, fileTypeIcon } from '@/lib/files/preview'
import { rawUrlResolver, type RawUrlFor } from '@/lib/files/raw-url'
import { FileTextIcon, Play } from '@/lib/icons'
import { cn } from '@/lib/utils'
import { useTranslations } from 'next-intl'

type AttachmentTileProps = {
    /** Absent on read-only transcripts rendered outside a Box: the tile stays inert. */
    agentId?: string
    path: string
    /** Shown instead of the file name, e.g. once the composer's uniqueness prefix is stripped. */
    label?: string
    /** Where the bytes come from when they are not a Box's: the foreman's bucket, the design lab. */
    rawUrlFor?: RawUrlFor
    onOpen: () => void
    /** A lone image keeps its own proportions instead of being cropped into the square grid. */
    standalone?: boolean
    className?: string
}

const PRESSABLE = 'transition-opacity disabled:cursor-default enabled:hover:opacity-90'
const STEM_AND_EXTENSION = /^(.*)(\.[a-z0-9]{1,8})$/i

/** One file rendered as a clickable tile: an image, the first frame of a video, the start of a document, a typed glyph otherwise. */
export function AttachmentTile({ agentId, path, label, rawUrlFor, onOpen, standalone = false, className }: AttachmentTileProps) {
    const t = useTranslations('chat.attachments')
    const name = label ?? path.split('/').pop() ?? path
    const src = rawUrlResolver(agentId, rawUrlFor)?.(path) ?? null
    const kind = filePreviewKind(name)
    const button = { type: 'button', onClick: onOpen, disabled: !src, title: name, 'aria-label': t('open', { name }), 'data-picture-src': (kind === 'image' && src) || undefined } as const

    if (standalone && src && kind === 'image') {
        return (
            <button {...button} className={cn('relative overflow-hidden rounded-2xl bg-muted', PRESSABLE, className)}>
                <img src={src} alt={name} loading="lazy" decoding="async" className="max-h-64 max-w-full object-contain" />
            </button>
        )
    }

    const showsItself = !!src && (kind === 'image' || kind === 'video')

    return (
        <button {...button} className={cn('relative size-28 overflow-hidden rounded-2xl bg-muted', PRESSABLE, className)}>
            <Thumb src={src} name={name} />
            {!showsItself && (
                <span className="absolute inset-x-1.5 bottom-1.5 flex justify-center">
                    <FileName name={name} className="max-w-full rounded-full bg-black/60 px-2 py-1 text-[10px] font-medium text-white backdrop-blur-sm" />
                </span>
            )}
            <Edge />
        </button>
    )
}

// Laid over the content, so a white page keeps its edge on a white thread.
function Edge() {
    return <span className="pointer-events-none absolute inset-0 rounded-2xl ring-1 ring-foreground/10 ring-inset" />
}

// The extension stays readable when the name is cut: it is what tells two versions of a file apart.
function FileName({ name, className }: { name: string; className?: string }) {
    const [, stem = name, extension] = STEM_AND_EXTENSION.exec(name) ?? []
    return (
        <span dir="ltr" className={cn('flex min-w-0 leading-tight', className)}>
            <span className="truncate">{stem}</span>
            {extension && <span className="shrink-0">{extension}</span>}
        </span>
    )
}

function Thumb({ src, name }: { src: string | null; name: string }) {
    const kind = filePreviewKind(name)
    if (src && kind === 'image') return <img src={src} alt={name} loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" />
    if (src && kind === 'video') {
        return (
            <>
                <video src={`${src}#t=0.1`} preload="metadata" muted playsInline className="pointer-events-none absolute inset-0 size-full object-cover" />
                <span className="pointer-events-none absolute inset-0 grid place-items-center">
                    <span className="grid size-8 place-items-center rounded-full bg-white/90 text-black shadow-sm">
                        <Play className="size-3.5 translate-x-px [&_*]:fill-current" />
                    </span>
                </span>
            </>
        )
    }
    return <FileContentThumb src={src} name={name} fallback={<TypedIcon name={name} />} />
}

function TypedIcon({ name }: { name: string }) {
    return (
        <span className="grid size-full place-items-center pb-6">
            <Icon icon={fileTypeIcon(name) ?? FileTextIcon} size="lg" />
        </span>
    )
}
