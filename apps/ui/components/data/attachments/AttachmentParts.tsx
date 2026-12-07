'use client'

import { formatBytes } from '@rerun/i18n/format'
import { Badge, GlassCheck } from '@rerun/ui/primitives'
import { useLocale, useTranslations } from 'next-intl'
import { type ComponentProps, type ReactNode, useRef } from 'react'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { DownloadIcon, EllipsisIcon, FileTextIcon, FilmIcon, ImageIcon, LockIcon, Play, Trash2Icon, UploadIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { ATTACHMENT_ACCEPT, ATTACHMENT_STATUS_TONES, ATTACHMENT_STATUSES, isUploading, type AttachmentKind, type AttachmentStatus, type RowAttachment, type RowAttachmentsProps } from './row-attachments'

const KIND_ICON = { video: FilmIcon, image: ImageIcon, pdf: FileTextIcon } as const

export function AttachmentKindIcon({ kind, className }: { kind: AttachmentKind; className?: string }) {
    const Icon = KIND_ICON[kind]
    return <Icon className={cn('size-4 text-muted-foreground', className)} />
}

/** What a received file looks like at a glance: the photo itself, the first frame of a video, or a PDF tile. */
export function AttachmentThumb({ attachment, className }: { attachment: RowAttachment; className?: string }) {
    const file = attachment.file
    return (
        <span className={cn('relative flex shrink-0 items-center justify-center overflow-hidden rounded-md border border-border bg-muted', !file && 'border-dashed bg-transparent', className)}>
            {!file ? (
                <UploadIcon className="size-4 text-muted-foreground" />
            ) : file.thumbnailUrl ? (
                // eslint-disable-next-line @next/next/no-img-element -- a private file streamed by the hub, no fixed size nor loader
                <img src={file.thumbnailUrl} alt="" className="size-full object-cover" />
            ) : file.kind === 'video' && file.url ? (
                // The first frame, read with a range request: no thumbnail is made on the machine.
                <video src={`${file.url}#t=0.1`} preload="metadata" muted playsInline aria-hidden className="size-full object-cover" />
            ) : (
                <AttachmentKindIcon kind={file.kind} />
            )}
            {file?.kind === 'video' && (
                <span className="absolute inset-0 flex items-center justify-center bg-black/25">
                    <Play className="size-3.5 fill-white text-white" />
                </span>
            )}
            {file?.progress !== undefined && file.progress < 1 && (
                <span className="absolute inset-x-1 bottom-1 h-1 overflow-hidden rounded-full bg-black/30">
                    <span className="block h-full rounded-full bg-white" style={{ width: `${Math.round(file.progress * 100)}%` }} />
                </span>
            )}
        </span>
    )
}

export function AttachmentStatusBadge({ status, fill, className }: { status: AttachmentStatus; fill?: 'soft' | 'media'; className?: string }) {
    const t = useTranslations('data.attachments.status')
    return (
        <Badge size="xs" tone={ATTACHMENT_STATUS_TONES[status]} glow={false} fill={fill} leading={status === 'verified' ? <GlassCheck size={11} /> : undefined} className={className}>
            {t(status)}
        </Badge>
    )
}

/** Opens the file picker for one requested piece, or for new pieces when `requestId` is absent. */
export function AttachmentUploadButton({ onUpload, requestId, children, ...button }: { onUpload: RowAttachmentsProps['onUpload']; requestId?: string; children: ReactNode } & Pick<ComponentProps<typeof Button>, 'variant' | 'size' | 'className'>) {
    const input = useRef<HTMLInputElement>(null)
    return (
        <>
            <input
                ref={input}
                type="file"
                accept={ATTACHMENT_ACCEPT}
                multiple={!requestId}
                className="hidden"
                onChange={event => {
                    const files = Array.from(event.target.files ?? [])
                    event.target.value = ''
                    if (files.length) onUpload(files, requestId)
                }}
            />
            <Button type="button" variant="outline" size="sm" {...button} onClick={() => input.current?.click()}>
                {children}
            </Button>
        </>
    )
}

/** Download and remove, behind the ellipsis of a piece. */
export function AttachmentActions({ attachment, onRemove, className }: { attachment: RowAttachment; onRemove: (id: string) => void; className?: string }) {
    const t = useTranslations('data.attachments')
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon-sm" aria-label={t('more')} className={className}>
                    <EllipsisIcon className="size-4" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
                {attachment.file && !isUploading(attachment) && (
                    <DropdownMenuItem asChild>
                        <a href={attachment.file.url} download={attachment.file.name}>
                            <DownloadIcon />
                            {t('download')}
                        </a>
                    </DropdownMenuItem>
                )}
                <DropdownMenuItem variant="destructive" onSelect={() => onRemove(attachment.id)}>
                    <Trash2Icon />
                    {t('remove')}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

/** "2 of 4 verified", and who may see the files. */
export function AttachmentsHeader({ attachments, action }: { attachments: readonly RowAttachment[]; action?: ReactNode }) {
    const t = useTranslations('data.attachments')
    const verified = attachments.filter(attachment => attachment.status === 'verified').length
    return (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
            <div className="flex min-w-0 flex-col">
                <span className="text-sm font-medium text-foreground">{t('title')}</span>
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                    <LockIcon className="size-3 shrink-0" />
                    <span className="truncate">{attachments.length > 0 ? t('summary', { verified, total: attachments.length }) : t('privacy')}</span>
                </span>
            </div>
            {action}
        </div>
    )
}

/** The size and the person behind a file, or why there is none yet. */
export function useAttachmentMeta() {
    const t = useTranslations('data.attachments')
    const locale = useLocale()
    return (attachment: RowAttachment): string => {
        const file = attachment.file
        if (!file) return t('waiting')
        if (file.progress !== undefined && file.progress < 1) return t('uploading', { percent: Math.round(file.progress * 100) })
        const size = formatBytes(file.size, locale)
        return file.uploadedBy ? t('fileMeta', { size, name: file.uploadedBy }) : size
    }
}

/** The status badge, which opens the three statuses. A piece with no file yet can only be requested. */
export function AttachmentStatusMenu({ attachment, onChange, fill }: { attachment: RowAttachment; onChange: (status: AttachmentStatus) => void; fill?: 'soft' | 'media' }) {
    const t = useTranslations('data.attachments.status')
    return (
        <DropdownMenu>
            <DropdownMenuTrigger className="shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={t('change')}>
                <AttachmentStatusBadge status={attachment.status} fill={fill} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
                <DropdownMenuRadioGroup value={attachment.status} onValueChange={value => onChange(value as AttachmentStatus)}>
                    {ATTACHMENT_STATUSES.map(status => (
                        <DropdownMenuRadioItem key={status} value={status} disabled={status !== 'requested' && !attachment.file}>
                            {t(status)}
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
