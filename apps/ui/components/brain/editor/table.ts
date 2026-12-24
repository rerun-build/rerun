import { Table, TableCell, TableHeader, TableKit } from '@tiptap/extension-table'
import { Fragment, type Node as ProseMirrorNode } from '@tiptap/pm/model'
import type { MarkdownNodeSpec } from 'tiptap-markdown'

type SerializerState = Parameters<MarkdownNodeSpec['serialize']>[0] & { out: string; inTable: boolean }

type CellAlign = 'left' | 'center' | 'right'

const DELIMITERS: Record<CellAlign, string> = { left: ':---', center: ':---:', right: '---:' }

// A pipe splits a cell unless it is escaped by an odd number of backslashes.
const escapeCellPipes = (markdown: string) => markdown.replace(/(\\*)\|/g, (match, slashes: string) => (slashes.length % 2 ? match : `${slashes}\\|`))

const withoutLineBreaks = (paragraph: ProseMirrorNode) => {
    const inline: ProseMirrorNode[] = []
    paragraph.forEach(child => inline.push(child.type.name === 'hardBreak' ? paragraph.type.schema.text(' ', child.marks) : child))
    return paragraph.copy(Fragment.fromArray(inline))
}

// A GFM cell holds one line: a line break or a second paragraph typed into it keeps its text on that line.
function writeCell(state: SerializerState, cell: ProseMirrorNode) {
    const start = state.out.length
    cell.forEach((paragraph, _offset, index) => {
        if (index) state.out += ' '
        state.renderInline(withoutLineBreaks(paragraph))
    })
    const written = state.out.slice(start).replace(/\\?\n/g, ' ').trim()
    state.out = state.out.slice(0, start) + escapeCellPipes(written)
}

// tiptap-markdown's own table writer skips a cell whose text is empty, so a cell holding only a
// [[link]] came back blank, and it drops the column alignment. Every row is written as GFM here.
const BrainTable = Table.extend({
    addStorage() {
        const markdown: MarkdownNodeSpec = {
            serialize(state, node) {
                const writer = state as SerializerState
                writer.inTable = true
                node.forEach((row, _offset, rowIndex) => {
                    if (rowIndex) writer.ensureNewLine()
                    writer.write('| ')
                    row.forEach((cell, _cellOffset, cellIndex) => {
                        if (cellIndex) writer.out += ' | '
                        writeCell(writer, cell)
                    })
                    writer.out += ' |'
                    if (rowIndex === 0) {
                        const delimiters: string[] = []
                        row.forEach(cell => delimiters.push(DELIMITERS[cell.attrs.align as CellAlign] ?? '---'))
                        writer.ensureNewLine()
                        writer.write(`| ${delimiters.join(' | ')} |`)
                    }
                })
                writer.inTable = false
                writer.closeBlock(node)
            },
            parse: {},
        }
        return { markdown }
    },
})

// A wide table scrolls inside its own frame (TableView wraps it), never the page; its columns keep
// `cellMinWidth` so a phone scrolls a readable grid rather than a column of single words.
export const brainTableClassName = [
    '[&_.tableWrapper]:my-4 [&_.tableWrapper]:max-w-full [&_.tableWrapper]:overflow-x-auto',
    '[&_table]:w-full [&_table]:border-collapse [&_table]:text-sm [&_table]:leading-6',
    '[&_th]:border [&_th]:border-border [&_th]:bg-muted/40 [&_th]:px-3 [&_th]:py-1.5 [&_th]:text-start [&_th]:align-top [&_th]:font-medium [&_th]:text-foreground',
    '[&_td]:border [&_td]:border-border [&_td]:px-3 [&_td]:py-1.5 [&_td]:align-top',
    '[&_th_p]:mt-0 [&_td_p]:mt-0 [&_.selectedCell]:bg-accent/40',
].join(' ')

// A cell holds only paragraphs, the one block a GFM cell can write back: a divider, a diagram, code
// or a list never shows in a cell that the saved page would not keep.
export const BrainTables = [
    TableKit.configure({ table: false, tableCell: false, tableHeader: false }),
    BrainTable.configure({ resizable: false, cellMinWidth: 96 }),
    TableCell.extend({ content: 'paragraph+' }),
    TableHeader.extend({ content: 'paragraph+' }),
]
