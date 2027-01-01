'use client'

import { MOTION } from '@rerun/ui/motion'
import { motion } from 'motion/react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { Skeleton } from '@/components/ui/skeleton'
import { hasContentThumbnail, loadContentThumbnail, type ContentThumbnail } from '@/lib/files/content-thumbnail'
import { cn } from '@/lib/utils'
import { useInViewport } from './useFileThumbnails'

type Loaded = { src: string; thumbnail: ContentThumbnail | null }

// A machine that restarts or a hub under load outlasts one retry: the tile would keep its icon until a reload.
const RETRY_AFTER_MS = [10_000, 30_000, 60_000]
const MARKDOWN_EMPHASIS = /(\*\*|`)([^*`]+)\1/g

type FileContentThumbProps = {
    src: string | null
    name: string
    /** Stands for a file with nothing to show: an archive, a locked PDF, an empty text. */
    fallback: ReactNode
}

/** The first page of a PDF, the first lines of a text or of a table, read once its frame is on screen. */
export function FileContentThumb({ src, name, fallback }: FileContentThumbProps) {
    const ref = useRef<HTMLSpanElement>(null)
    const visible = useInViewport(ref)
    const [loaded, setLoaded] = useState<Loaded | null>(null)
    const readable = !!src && hasContentThumbnail(name)
    const current = loaded?.src === src ? loaded : null

    useEffect(() => {
        if (!visible || !readable) return
        let cancelled = false
        let retry: ReturnType<typeof setTimeout> | undefined
        const show = (thumbnail: ContentThumbnail | null) => !cancelled && setLoaded({ src, thumbnail })
        const read = (failures: number) =>
            loadContentThumbnail(src, name).then(show, () => {
                show(null)
                if (!cancelled && failures < RETRY_AFTER_MS.length) retry = setTimeout(() => void read(failures + 1), RETRY_AFTER_MS[failures])
            })
        void read(0)
        return () => {
            cancelled = true
            clearTimeout(retry)
        }
    }, [visible, readable, src, name])

    if (readable && !current) {
        return (
            <span ref={ref} className="absolute inset-0 block">
                <Skeleton className="size-full rounded-none" />
            </span>
        )
    }

    const thumbnail = current?.thumbnail
    return (
        <span ref={ref} className="absolute inset-0 block">
            {thumbnail ? (
                <motion.span {...MOTION.fade} className="absolute inset-0 block overflow-hidden">
                    <Content thumbnail={thumbnail} />
                </motion.span>
            ) : (
                fallback
            )}
        </span>
    )
}

// Sizes follow the width of the frame, so the same head reads as a page in a tile and in a chip.
function Content({ thumbnail }: { thumbnail: ContentThumbnail }) {
    if (thumbnail.kind === 'page') return <img src={thumbnail.src} alt="" className="size-full bg-white object-cover object-left-top" />
    return (
        <span className="@container block size-full overflow-hidden bg-card text-start text-foreground/75">
            {thumbnail.kind === 'table' ? <TableHead rows={thumbnail.rows} /> : <TextHead text={thumbnail.text} code={thumbnail.code} />}
        </span>
    )
}

function TextHead({ text, code }: { text: string; code: boolean }) {
    return (
        <span className={cn('block size-full overflow-hidden p-[8cqw] text-[6.5cqw] leading-[1.5] mask-b-from-75%', code ? 'font-mono whitespace-pre mask-r-from-80%' : 'break-words whitespace-pre-wrap')}>
            {code
                ? text
                : text.split('\n').map((line, index) => {
                      const title = /^#{1,6}\s+(.*)/.exec(line)?.[1]
                      return (
                          <span key={index} className={cn('block', title && 'font-semibold text-foreground')}>
                              {(title ?? line).replace(MARKDOWN_EMPHASIS, '$2') || '\u00a0'}
                          </span>
                      )
                  })}
        </span>
    )
}

function TableHead({ rows }: { rows: string[][] }) {
    const columns = Math.max(...rows.map(row => row.length))
    return (
        <span className="grid text-[6.5cqw] leading-none" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
            {rows.flatMap((row, r) =>
                Array.from({ length: columns }, (_, c) => (
                    <span key={`${r}:${c}`} className={cn('truncate border-e border-b border-border px-[3cqw] py-[3.2cqw]', c === 0 && 'ps-[8cqw]', r === 0 && 'bg-muted pt-[6cqw] font-semibold text-foreground')}>
                        {row[c] || '\u00a0'}
                    </span>
                ))
            )}
        </span>
    )
}
