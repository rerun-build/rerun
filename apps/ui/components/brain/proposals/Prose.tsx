'use client'

import { BrainDiagramPicture } from '@/components/brain/editor/diagram/BrainDiagramPicture'
import { DIAGRAM_LANGUAGE } from '@/components/brain/editor/diagram/extension'
import { hideLinkPipes, showLinkPipes } from '@/components/brain/editor/wikilink'
import { cn } from '@/lib/utils'
import type { ReactNode } from 'react'

const WIKILINK = /\[\[([^\]|\n]+)(?:\|([^\]\n]*))?\]\]/g

function Inline({ text }: { text: string }) {
    const parts: ReactNode[] = []
    let cursor = 0
    for (const match of text.matchAll(WIKILINK)) {
        if (match.index > cursor) parts.push(text.slice(cursor, match.index))
        parts.push(
            <span key={match.index} className="font-medium underline decoration-current/30 underline-offset-2">
                {match[2]?.trim() || match[1]}
            </span>
        )
        cursor = match.index + match[0].length
    }
    if (cursor < text.length) parts.push(text.slice(cursor))
    return <>{parts}</>
}

type LineShape = { kind: 'heading' | 'bullet' | 'text'; text: string }

type ColumnAlign = 'start' | 'center' | 'end'

type ProseBlock = LineShape | { kind: 'fence'; language: string; text: string } | { kind: 'table'; rows: string[][]; aligns: ColumnAlign[] }

const FENCE = /^\s*(```+|~~~+)\s*([\w-]*)/
const TABLE_ROW = /^\s*\|/
const TABLE_DELIMITER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/

const tableCells = (row: string) =>
    hideLinkPipes(row.trim())
        .replace(/^\|/, '')
        .replace(/(?<!\\)\|$/, '')
        .split(/(?<!\\)\|/)
        .map(cell => showLinkPipes(cell).trim().replace(/\\\|/g, '|'))

const columnAlign = (delimiter: string): ColumnAlign => (delimiter.endsWith(':') ? (delimiter.startsWith(':') ? 'center' : 'end') : 'start')

// A fenced block or a table stays whole, so a diagram, a snippet or a grid reads as one piece rather than as loose lines.
export function proseBlocks(markdown: string): ProseBlock[] {
    const blocks: ProseBlock[] = []
    const lines = markdown.split('\n')
    for (let index = 0; index < lines.length; index++) {
        const line = lines[index]
        const fence = FENCE.exec(line)
        if (fence) {
            const body: string[] = []
            while (++index < lines.length && !lines[index].trim().startsWith(fence[1])) body.push(lines[index])
            blocks.push({ kind: 'fence', language: fence[2].toLowerCase(), text: body.join('\n') })
            continue
        }
        if (TABLE_ROW.test(line) && TABLE_DELIMITER.test(lines[index + 1] ?? '')) {
            const rows = [tableCells(line)]
            const aligns = tableCells(lines[++index]).map(columnAlign)
            while (index + 1 < lines.length && TABLE_ROW.test(lines[index + 1])) rows.push(tableCells(lines[++index]))
            blocks.push({ kind: 'table', rows, aligns })
            continue
        }
        if (line.trim() && !/^\s*-\s*$/.test(line)) blocks.push(shapeOf(line))
    }
    return blocks
}

function shapeOf(line: string): LineShape {
    const heading = /^#{1,6}\s+(.*)$/.exec(line)
    if (heading) return { kind: 'heading', text: heading[1] }
    const bullet = /^\s*-\s+(.*)$/.exec(line)
    if (bullet) return { kind: 'bullet', text: bullet[1] }
    return { kind: 'text', text: line }
}

function Block({ shape, children, className }: { shape: LineShape['kind']; children: ReactNode; className?: string }) {
    if (shape === 'heading') return <h3 className={cn('pt-3 text-[13px] font-semibold text-foreground first:pt-0', className)}>{children}</h3>
    if (shape === 'bullet')
        return (
            <div className={cn('flex gap-2 text-sm leading-relaxed', className)}>
                <span className="mt-[9px] size-1 shrink-0 rounded-full bg-muted-foreground/60" />
                <span className="min-w-0 flex-1">{children}</span>
            </div>
        )
    return <p className={cn('text-sm leading-relaxed', className)}>{children}</p>
}

function Fence({ language, text }: { language: string; text: string }) {
    if (language === DIAGRAM_LANGUAGE) return <BrainDiagramPicture source={text} className="rounded-lg bg-muted/60" />
    return (
        <pre dir="ltr" className="overflow-x-auto rounded-lg bg-muted/60 p-3 font-mono text-xs leading-5 whitespace-pre">
            <code>{text}</code>
        </pre>
    )
}

const ALIGN_CLASS: Record<ColumnAlign, string> = { start: 'text-start', center: 'text-center', end: 'text-end' }

function Table({ rows, aligns }: { rows: string[][]; aligns: ColumnAlign[] }) {
    const [head, ...body] = rows
    const alignOf = (column: number) => ALIGN_CLASS[aligns[column] ?? 'start']
    return (
        <div className="my-2 max-w-full overflow-x-auto">
            <table className="w-full border-collapse text-sm leading-6">
                <thead>
                    <tr>
                        {head.map((cell, index) => (
                            <th key={index} className={cn('border border-border bg-muted/40 px-2.5 py-1 align-top font-medium text-foreground', alignOf(index))}>
                                <Inline text={cell} />
                            </th>
                        ))}
                    </tr>
                </thead>
                <tbody>
                    {body.map((row, rowIndex) => (
                        <tr key={rowIndex}>
                            {row.map((cell, index) => (
                                <td key={index} className={cn('border border-border px-2.5 py-1 align-top', alignOf(index))}>
                                    <Inline text={cell} />
                                </td>
                            ))}
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    )
}

export function Prose({ markdown, className }: { markdown: string; className?: string }) {
    return (
        <div className={cn('space-y-1', className)}>
            {proseBlocks(markdown).map((block, index) =>
                block.kind === 'fence' ? (
                    <Fence key={index} language={block.language} text={block.text} />
                ) : block.kind === 'table' ? (
                    <Table key={index} rows={block.rows} aligns={block.aligns} />
                ) : (
                    <Block key={index} shape={block.kind}>
                        <Inline text={block.text} />
                    </Block>
                ),
            )}
        </div>
    )
}
