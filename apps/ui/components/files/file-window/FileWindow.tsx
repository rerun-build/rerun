'use client'

import { MOTION } from '@rerun/ui/motion'
import { AnimatePresence, motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { memo, useEffect, useRef } from 'react'

import { FloatingWindow } from '@/components/browser/FloatingWindow'
import { CopyImageButton } from '@/components/files/CopyImageButton'
import { FilePreview } from '@/components/files/FilePreview'
import { useFileContent } from '@/components/files/useFileContent'
import { Button } from '@/components/ui/button'
import { TooltipLabeled } from '@/components/ui/tooltip'
import { filePreviewKind, fileTypeIcon } from '@/lib/files/preview'
import { DownloadIcon, FileTextIcon, type LucideIcon, XIcon } from '@/lib/icons'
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
                    <FileTabs files={files} activeUrl={file.rawUrl} onSelect={onActiveChange} onClose={onCloseFile} />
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

function FileTabs({ files, activeUrl, onSelect, onClose }: { files: OpenedFile[]; activeUrl: string; onSelect: (rawUrl: string) => void; onClose: (rawUrl: string) => void }) {
    const t = useTranslations('agent.openChatsTabs')
    const list = useRef<HTMLDivElement>(null)
    useEffect(() => {
        // The whole tab, its close button included.
        list.current?.querySelector('[aria-selected="true"]')?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }, [activeUrl])

    return (
        <div ref={list} role="tablist" className="flex min-w-0 flex-1 items-center gap-1 scroll-pe-4 overflow-x-auto pe-4 ltr:mask-r-from-[calc(100%-1rem)] rtl:mask-l-from-[calc(100%-1rem)] [scrollbar-width:none]">
            <AnimatePresence initial={false} mode="popLayout">
                {files.map(file => {
                    const active = file.rawUrl === activeUrl
                    return (
                        <motion.div
                            key={file.rawUrl}
                            layout="position"
                            {...MOTION.pop}
                            className={cn('group/tab flex h-8 shrink-0 items-center rounded-lg text-[0.8rem] transition-colors duration-(--motion-fast) ease-standard', active ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground')}
                        >
                            <button type="button" role="tab" aria-selected={active} title={file.name} onClick={() => onSelect(file.rawUrl)} className={cn('flex h-full items-center gap-1.5 ps-2', active ? 'pe-1' : 'pe-2')}>
                                <FileGlyph icon={fileTypeIcon(file.name) ?? FileTextIcon} />
                                <span className="max-w-32 truncate">{file.name}</span>
                            </button>
                            {active && files.length > 1 && (
                                <button type="button" aria-label={t('closeTab', { title: file.name })} onClick={() => onClose(file.rawUrl)} className="me-1 flex size-5 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground">
                                    <XIcon className="size-3" />
                                </button>
                            )}
                        </motion.div>
                    )
                })}
            </AnimatePresence>
        </div>
    )
}
