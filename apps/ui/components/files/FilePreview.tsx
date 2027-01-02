'use client'

import { CsvTable } from '@/components/published/viewers/CsvTable'
import { DOCUMENT_CLASS } from '@/components/published/viewers/document-class'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { filePreviewKind, framedHtmlDocument, textPreviewFormat, type TextPreviewFormat } from '@/lib/files/preview'
import { Code2, DownloadIcon, EyeIcon, FileIcon } from '@/lib/icons'
import { readCsvTable } from '@/lib/published/csv'
import { withoutFrontmatter } from '@/lib/published/viewer-kind'
import { cn } from '@/lib/utils'
import { Markdown } from '@rerun/ui/markdown'
import { useTranslations } from 'next-intl'
import { useMemo, useState } from 'react'

type FilePreviewProps = {
    fileName: string
    content: string | null
    rawUrl: string
    loading: boolean
    // `content` is only the beginning of the file.
    truncated?: boolean
}

export function FilePreview({ fileName, content, rawUrl, loading, truncated = false }: FilePreviewProps) {
    const t = useTranslations('files.preview')
    if (loading) return <FilePreviewSkeleton />

    const kind = filePreviewKind(fileName)

    if (kind === 'image') {
        return (
            <div className="flex h-full items-center justify-center overflow-auto bg-muted p-3">
                <img src={rawUrl} alt={fileName} className="max-h-full max-w-full object-contain" />
            </div>
        )
    }
    if (kind === 'pdf') return <iframe src={rawUrl} title={fileName} className="h-full w-full bg-white" />
    if (kind === 'audio') {
        return (
            <div className="flex h-full items-center justify-center p-4">
                <audio controls src={rawUrl} className="w-full max-w-md" />
            </div>
        )
    }
    if (kind === 'video') {
        return (
            <div className="flex h-full items-center justify-center overflow-auto bg-muted p-3">
                <video controls src={rawUrl} className="max-h-full max-w-full" />
            </div>
        )
    }
    // An extension we do not know can still hide a binary: a zip or OLE package carries NUL bytes, so it is
    // offered as a download. A text file in another encoding still draws, its accents as U+FFFD.
    if (kind === 'text' && content !== null && !content.includes('\u0000')) {
        const format = textPreviewFormat(fileName)
        if (format === 'plain') return <SourceText content={content} />
        return <RenderedText key={fileName} fileName={fileName} format={format} content={content} truncated={truncated} />
    }

    return (
        <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center text-muted-foreground">
            <FileIcon className="size-8" />
            <p className="text-xs">{t('noPreview')}</p>
            <Button asChild variant="outline" size="sm">
                <a href={rawUrl} download={fileName}>
                    <DownloadIcon className="size-3.5" />
                    {t('download')}
                </a>
            </Button>
        </div>
    )
}

function SourceText({ content, className }: { content: string; className?: string }) {
    return <pre className={cn('h-full overflow-auto p-3 text-xs font-mono whitespace-pre-wrap break-all', className)}>{content}</pre>
}

function RenderedText({ fileName, format, content, truncated }: { fileName: string; format: Exclude<TextPreviewFormat, 'plain'>; content: string; truncated: boolean }) {
    const t = useTranslations('files.preview')
    const [showSource, setShowSource] = useState(false)
    const toggleLabel = showSource ? t('showRendered') : t('showSource')
    // The header of a table takes the whole top: its toggle sits at the bottom, clear of the window's resize corner.
    const toggleAtBottom = format === 'table'

    return (
        <div className="relative h-full">
            {showSource ? (
                <SourceText content={content} className={toggleAtBottom ? 'pb-12' : 'pe-12'} />
            ) : format === 'html' ? (
                // No scripts and an opaque origin: whatever a coworker wrote in the page can neither run
                // nor reach the app's session. Popups only, so its links open in a tab of their own.
                <iframe sandbox="allow-popups allow-popups-to-escape-sandbox" srcDoc={framedHtmlDocument(content)} title={fileName} className="h-full w-full bg-white" />
            ) : format === 'table' ? (
                <TableText content={content} truncated={truncated} />
            ) : (
                <div className="h-full overflow-auto py-4 pe-12 ps-4 sm:ps-6">
                    <Markdown content={withoutFrontmatter(content)} className={DOCUMENT_CLASS} />
                </div>
            )}
            <div className={cn('absolute rounded-md bg-background shadow-sm', toggleAtBottom ? 'end-4 bottom-4' : 'end-2 top-2')}>
                <Button size="icon-sm" variant="outline" onClick={() => setShowSource(current => !current)} title={toggleLabel} aria-label={toggleLabel}>
                    {showSource ? <EyeIcon className="size-4" /> : <Code2 className="size-4" />}
                </Button>
            </div>
        </div>
    )
}

function TableText({ content, truncated }: { content: string; truncated: boolean }) {
    const table = useMemo(() => readCsvTable(content, truncated), [content, truncated])
    return (
        <div className="isolate h-full overflow-auto pb-12">
            <CsvTable {...table} />
        </div>
    )
}

const BODY_WIDTHS = ['w-4/5', 'w-full', 'w-3/5', 'w-11/12', 'w-2/3', 'w-3/4', 'w-1/2']

function FilePreviewSkeleton() {
    return (
        <div className="h-full space-y-1.5 p-3">
            {BODY_WIDTHS.map((width, index) => (
                <Skeleton key={index} className={`h-3 ${width}`} />
            ))}
        </div>
    )
}
