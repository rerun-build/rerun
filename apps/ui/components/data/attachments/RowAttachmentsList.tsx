'use client'

import { ROW_FILE_LABEL_MAX } from '@rerun/contracts'
import { PANEL_CARD } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { FileDropzone } from '@/components/ui/file-dropzone'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { PlusIcon, UploadIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { AttachmentActions, AttachmentStatusBadge, AttachmentStatusMenu, AttachmentsHeader, AttachmentThumb, AttachmentUploadButton, useAttachmentMeta } from './AttachmentParts'
import { ATTACHMENT_ACCEPT, isUploading, type RowAttachmentsProps } from './row-attachments'

/** Names the piece to ask for: Enter or Add sends it, Escape or leaving it empty puts the field away. */
function RequestField({ onRequest, onDone }: { onRequest: (label: string) => void; onDone: () => void }) {
    const t = useTranslations('data.attachments')
    const [label, setLabel] = useState('')
    const submit = () => {
        const trimmed = label.trim()
        if (trimmed) onRequest(trimmed)
        onDone()
    }
    return (
        <form
            className="flex min-h-14 items-center gap-2 border-b border-border px-3 py-2"
            onSubmit={event => {
                event.preventDefault()
                submit()
            }}
        >
            <Input
                autoFocus
                value={label}
                maxLength={ROW_FILE_LABEL_MAX}
                placeholder={t('requestPlaceholder')}
                aria-label={t('request')}
                className="h-8"
                onChange={event => setLabel(event.target.value)}
                onKeyDown={event => event.key === 'Escape' && onDone()}
                onBlur={() => !label.trim() && onDone()}
            />
            <Button type="submit" size="sm" disabled={!label.trim()}>
                {t('add')}
            </Button>
        </form>
    )
}

/** One line per piece, its status a badge that opens the three statuses. */
/** Two lines shaped like a piece (thumbnail, name, meta, badge) while the row's pieces are read. */
function PieceSkeletons() {
    return (
        <div aria-hidden className="flex flex-col">
            {[0, 1].map(index => (
                <div key={index} className="flex min-h-14 items-center gap-3 border-b border-border px-3 py-2 last:border-b-0">
                    <Skeleton className="size-10 shrink-0 rounded-md" />
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                        <Skeleton className="h-3.5 w-2/5" />
                        <Skeleton className="h-3 w-1/4" />
                    </div>
                    <Skeleton className="h-5 w-16 shrink-0 rounded-full" />
                </div>
            ))}
        </div>
    )
}

export function RowAttachmentsList({ attachments, loading = false, onUpload, onStatusChange, onRemove, onRequest, className }: RowAttachmentsProps) {
    const t = useTranslations('data.attachments')
    const metaOf = useAttachmentMeta()
    const [requesting, setRequesting] = useState(false)
    return (
        <section className={cn('flex flex-col gap-3', className)}>
            <AttachmentsHeader
                attachments={attachments}
                action={
                    <Button variant="ghost" size="sm" onClick={() => setRequesting(true)}>
                        <PlusIcon />
                        {t('request')}
                    </Button>
                }
            />
            <FileDropzone onFiles={files => onUpload(files)} accept={ATTACHMENT_ACCEPT} multiple overlayLabel={t('dropOverlay')}>
                <div className={cn(PANEL_CARD, 'flex flex-col bg-background')}>
                    {loading && <PieceSkeletons />}
                    {attachments.map(attachment => (
                        <div key={attachment.id} className="flex min-h-14 items-center gap-3 border-b border-border px-3 py-2 last:border-b-0">
                            <AttachmentThumb attachment={attachment} className="size-10" />
                            <div className="flex min-w-0 flex-1 flex-col">
                                <span className="truncate text-sm text-foreground">{attachment.label}</span>
                                <span className="truncate text-xs text-muted-foreground">{metaOf(attachment)}</span>
                            </div>
                            {isUploading(attachment) ? (
                                <AttachmentStatusBadge status={attachment.status} className="shrink-0" />
                            ) : attachment.file ? (
                                <AttachmentStatusMenu attachment={attachment} onChange={status => onStatusChange(attachment.id, status)} />
                            ) : (
                                <AttachmentUploadButton onUpload={onUpload} requestId={attachment.id} size="xs">
                                    <UploadIcon />
                                    {t('upload')}
                                </AttachmentUploadButton>
                            )}
                            <AttachmentActions attachment={attachment} onRemove={onRemove} className="-me-1.5" />
                        </div>
                    ))}
                    {requesting && <RequestField onRequest={onRequest} onDone={() => setRequesting(false)} />}
                    <div className={cn('flex flex-wrap items-center justify-center gap-x-2 gap-y-1 px-3 py-4 text-center text-xs text-muted-foreground', (loading || attachments.length > 0 || requesting) && 'border-t border-dashed border-border')}>
                        <span>{t('drop')}</span>
                        <AttachmentUploadButton onUpload={onUpload} variant="link" size="xs" className="h-auto px-0">
                            {t('browse')}
                        </AttachmentUploadButton>
                    </div>
                </div>
            </FileDropzone>
        </section>
    )
}
