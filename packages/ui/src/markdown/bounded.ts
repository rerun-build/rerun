import type { Options } from 'react-markdown'

type RemarkRehypeOptions = NonNullable<Options['remarkRehypeOptions']>
type RowHandler = NonNullable<NonNullable<RemarkRehypeOptions['handlers']>['tableRow']>
type MarkdownNode = { type: string; children?: MarkdownNode[]; identifier?: string; url?: string; title?: string | null; alt?: string | null; value?: string }

// What the references of a text may copy of their addresses and titles, in lengths of that text.
const MAX_REFERENCE_EXPANSION = 8

// The cells a row lacks are one cell that spans them: drawn the same, and a table weighs what was written.
const tableRow: RowHandler = (state, node, parent) => {
    const align = parent?.type === 'table' ? parent.align : undefined
    const tagName = parent?.children[0] === node ? 'th' : 'td'
    const written: MarkdownNode[] = node.children
    const width = align?.length ?? written.length
    const cells = written.slice(0, width).map((cell, column) => {
        const side = align?.[column]
        const result = { type: 'element' as const, tagName, properties: side ? { align: side } : {}, children: state.all(cell as Parameters<typeof state.all>[0]) }
        state.patch(cell as Parameters<typeof state.patch>[0], result)
        return result
    })
    const missing = width - cells.length
    if (missing > 0) cells.push({ type: 'element', tagName, properties: { colSpan: missing } as (typeof cells)[number]['properties'], children: [] })
    const row = { type: 'element' as const, tagName: 'tr', properties: {}, children: state.wrap(cells, true) }
    state.patch(node, row)
    return row
}

export const boundedRehypeOptions: RemarkRehypeOptions = { handlers: { tableRow } }

function eachNode(node: MarkdownNode, visit: (node: MarkdownNode) => void): void {
    visit(node)
    node.children?.forEach(child => eachNode(child, visit))
}

const definitionKey = (node: MarkdownNode) => String(node.identifier).toUpperCase()

// `[label]` copies the address its definition holds. Past the allowance, a reference stays as its words.
export function boundReferences() {
    return (tree: MarkdownNode, file: { toString(): string }) => {
        const sizes = new Map<string, number>()
        eachNode(tree, node => {
            if (node.type === 'definition' && !sizes.has(definitionKey(node))) sizes.set(definitionKey(node), (node.url?.length ?? 0) + (node.title?.length ?? 0))
        })
        if (sizes.size === 0) return

        let left = file.toString().length * MAX_REFERENCE_EXPANSION
        const fits = (node: MarkdownNode) => {
            if (node.type !== 'linkReference' && node.type !== 'imageReference') return true
            const size = sizes.get(definitionKey(node)) ?? 0
            if (size > left) return false
            left -= size
            return true
        }
        const wordsOf = (node: MarkdownNode): MarkdownNode[] => (node.type === 'imageReference' ? [{ type: 'text', value: node.alt ?? '' }] : (node.children ?? []))
        eachNode(tree, node => {
            node.children = node.children?.flatMap(child => (fits(child) ? [child] : wordsOf(child)))
        })
    }
}
