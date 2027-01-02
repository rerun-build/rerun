'use client'

import { MOTION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { memo } from 'react'

import { FloatingWindow } from '@/components/browser/FloatingWindow'
import { WindowTabs } from '@/components/browser/WindowTabs'
import { CopyImageButton } from '@/components/files/CopyImageButton'
import { FilePreview } from '@/components/files/FilePreview'
import { useFileContent } from '@/components/files/useFileContent'
import { Button } from '@/components/ui/button'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { filePreviewKind, fileTypeIcon } from '@/lib/files/preview'
import { DownloadIcon, FileTextIcon, type LucideIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { WindowPlace } from './placement'
import type { OpenedFile } from './useFileWindow'

type FileWindowProps = {
    files: OpenedFile[]
    activeUrl: string
    onActiveChange: (rawUrl: string) => void
    onCloseFile: (rawUrl: string) => void
    onClose: () => void
    onFocus: () => void
    minimized: boolean
    onMinimizedChange: (minimized: boolean) => void
    zIndex: number
    focusKey: number
    place: WindowPlace
}

// The files of the chat in a floating window, the chat still readable and writable beside it.
export function FileWindow({ files, activeUrl, onActiveChange, onCloseFile, place, ...frame }: FileWindowProps) {
    const file = files.find(known => known.rawUrl === activeUrl) ?? files[0]

    return (
        <FloatingWindow
            {...frame}
            title={file.name}
            icon={<FileGlyph icon={fileTypeIcon(file.name) ?? FileTextIcon} />}
            pillEnd={files.length > 1 ? <span className="text-muted-foreground tabular-nums">{`+${files.length - 1}`}</span> : undefined}
            initialOffset={place.offset}
            pillOffset={place.pill}
            initialSize={place.size}
            width="100%"
            bar={
                <>
                    <WindowTabs tabs={files.map(({ rawUrl, name }) => ({ id: rawUrl, title: name, icon: <FileGlyph icon={fileTypeIcon(name) ?? FileTextIcon} /> }))} activeId={file.rawUrl} onSelect={onActiveChange} onClose={onCloseFile} />
                    {filePreviewKind(file.name) === 'image' && <CopyImage key={file.rawUrl} file={file} />}
                    <Download file={file} />
                </>
            }
        >
            {({ moving, hidden }) => (
                <div className={cn('relative min-h-0', place.size ? 'flex-1' : 'h-[50dvh]', moving && 'pointer-events-none', hidden && 'hidden')}>
                    <motion.div key={file.rawUrl} {...MOTION.fade} className="absolute inset-0">
                        <FileContent file={file} />
                    </motion.div>
                </div>
            )}
        </FloatingWindow>
    )
}

// From a URL the browser has not cached: a file opened again shows as it is by then.
const shownUrl = (file: OpenedFile) => `${file.rawUrl}&opened=${file.openedAt}`

// Kept out of the renders of a window that moves: a long table or document is too heavy to draw on every frame.
const FileContent = memo(function FileContent({ file }: { file: OpenedFile }) {
    const { content, truncated, loading, error } = useFileContent(file)
    if (error) return <p className="p-3 text-xs text-destructive">{error}</p>
    // Opened again, a text is read again in place; any other kind is drawn anew.
    return <FilePreview key={filePreviewKind(file.name) === 'text' ? 'text' : file.openedAt} fileName={file.name} content={content} rawUrl={shownUrl(file)} loading={loading} truncated={truncated} />
})

function FileGlyph({ icon: Glyph }: { icon: LucideIcon }) {
    return <Glyph className="size-3.5 shrink-0 text-muted-foreground" />
}

function CopyImage({ file }: { file: OpenedFile }) {
    const t = useTranslations('chat.attachments')
    return (
        <TooltipLabeled label={t('copyImage')}>
            <CopyImageButton src={shownUrl(file)} className="shrink-0" />
        </TooltipLabeled>
    )
}

function Download({ file }: { file: OpenedFile }) {
    const t = useTranslations('chat.attachments')
    return (
        <TooltipLabeled label={t('download')}>
            <Button variant="ghost" size="icon-sm" asChild aria-label={t('download')} className="shrink-0">
                <a href={file.rawUrl} download={file.name}>
                    <DownloadIcon />
                </a>
            </Button>
        </TooltipLabeled>
    )
}
