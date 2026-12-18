import { BRAIN_CARD_TYPES, filesOfBox, foldText, pagesOfBox, slugify, type BrainBox, type BrainFileMeta, type BrainPageSummary, type BrainPageType } from '@rerun/contracts'

import type { IconName } from '@/components/ui/Icon'

// The icon of each type of page, the web's (apps/ui/lib/brain/page-icons.ts).
export const PAGE_TYPE_ICON: Record<BrainPageType, IconName> = {
    company: 'building',
    offering: 'tag',
    market: 'target',
    team: 'users',
    voice: 'megaphone',
    stack: 'wrench',
    priorities: 'flag',
    customer: 'handshake',
    competitor: 'chess',
    person: 'user',
    product: 'box',
    decision: 'gavel',
    note: 'file-text',
}

const isCardType = (type: BrainPageType) => (BRAIN_CARD_TYPES as readonly string[]).includes(type)

const RECENT_COUNT = 5

// What the Pages tab lists, as the web's sidebar files it: the latest pages on top, then the pages for
// everyone (the identity card, the products folded under one row, the rest), then each Box's. A page
// filed under a Box the person cannot open reads as filed for everyone, as on the web.
export function pagesTab(pages: readonly BrainPageSummary[], boxes: readonly BrainBox[]) {
    const everyone = pagesOfBox(null, pages, boxes)
    const byTitle = (a: BrainPageSummary, b: BrainPageSummary) => a.title.localeCompare(b.title)
    const cardOrder = (page: BrainPageSummary) => (BRAIN_CARD_TYPES as readonly string[]).indexOf(page.type)
    return {
        recent: [...pages].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, RECENT_COUNT),
        cards: everyone.filter(page => isCardType(page.type)).sort((a, b) => cardOrder(a) - cardOrder(b)),
        products: everyone.filter(page => page.type === 'product').sort(byTitle),
        others: everyone.filter(page => !isCardType(page.type) && page.type !== 'product').sort(byTitle),
    }
}

export const pagesInBox = (pages: readonly BrainPageSummary[], boxes: readonly BrainBox[], boxId: string) => pagesOfBox(boxId, pages, boxes).sort((a, b) => a.title.localeCompare(b.title))

export const filesInBox = (files: readonly BrainFileMeta[], boxId: string) => filesOfBox(boxId, files).sort((a, b) => a.path.localeCompare(b.path))

export const matches = (text: string, query: string) => foldText(text).includes(foldText(query.trim()))

// `[[slug]]`, `[[slug|Label]]` and `[[slug#heading]]`, the links the Brain writes between its pages.
const PAGE_LINK = /\[\[([a-z0-9-]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g

export const PAGE_LINK_SCHEME = 'brain-page:'

// The page's markdown with its links as markdown links the reader can follow, named after the page
// they reach when they carry no label. A link to a page the Brain does not hold stays plain text.
export function withPageLinks(content: string, titleOf: (slug: string) => string | undefined): string {
    return content.replace(PAGE_LINK, (_, slug: string, label?: string) => {
        const title = titleOf(slug)
        const text = label?.trim() || title || slug
        return title === undefined ? text : `[${text}](${PAGE_LINK_SCHEME}${slug})`
    })
}

export const pageLinkOf = (slug: string) => `[[${slug}]]`

// A new page gets its slug from its title, as the web's does.
export const slugOf = (title: string): string => slugify(title, { maxLength: 64 }) || 'page'

export function uniqueSlug(title: string, taken: ReadonlySet<string>): string {
    const base = slugOf(title)
    if (!taken.has(base)) return base
    let index = 2
    while (taken.has(`${base}-${index}`)) index++
    return `${base}-${index}`
}

// ---------------------------------------------------------------------------------------------
// The blocks of a page, as the editor edits them: one paragraph, heading, item, quote or fence each.
// What a block says keeps its inline markdown (bold, links), so a page goes back as it came.
// ---------------------------------------------------------------------------------------------

export type BlockKind = 'text' | 'heading' | 'subheading' | 'bullet' | 'number' | 'todo' | 'quote' | 'divider' | 'code'
// `info`: what follows the opening fence of a code block (its language).
export type Block = { kind: BlockKind; text: string; checked?: boolean; info?: string }

const PREFIXES: { kind: BlockKind; pattern: RegExp }[] = [
    { kind: 'todo', pattern: /^[-*] \[( |x|X)\] ?(.*)$/ },
    { kind: 'subheading', pattern: /^###\s+(.*)$/ },
    { kind: 'heading', pattern: /^#{1,2}\s+(.*)$/ },
    { kind: 'bullet', pattern: /^[-*+] (.*)$/ },
    { kind: 'number', pattern: /^\d+[.)] (.*)$/ },
    { kind: 'quote', pattern: /^> ?(.*)$/ },
]

export function blocksOf(markdown: string): Block[] {
    const lines = markdown.replace(/\r\n/g, '\n').split('\n')
    const blocks: Block[] = []
    let paragraph: string[] = []
    const flush = () => {
        if (paragraph.length) blocks.push({ kind: 'text', text: paragraph.join('\n') })
        paragraph = []
    }
    for (let index = 0; index < lines.length; index++) {
        const line = lines[index]
        if (line.startsWith('```')) {
            flush()
            const info = line.slice(3).trim()
            const code: string[] = []
            index++
            while (index < lines.length && !lines[index].startsWith('```')) code.push(lines[index++])
            blocks.push({ kind: 'code', text: code.join('\n'), ...(info ? { info } : {}) })
            continue
        }
        if (!line.trim()) {
            flush()
            continue
        }
        if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
            flush()
            blocks.push({ kind: 'divider', text: '' })
            continue
        }
        const prefixed = PREFIXES.map(({ kind, pattern }) => ({ kind, found: pattern.exec(line) })).find(entry => entry.found)
        if (prefixed?.found) {
            flush()
            if (prefixed.kind === 'todo') blocks.push({ kind: 'todo', text: prefixed.found[2], checked: prefixed.found[1].toLowerCase() === 'x' })
            else blocks.push({ kind: prefixed.kind, text: prefixed.found[1] })
            continue
        }
        paragraph.push(line)
    }
    flush()
    return blocks
}

function lineOf(block: Block, number: number): string {
    switch (block.kind) {
        case 'heading':
            return `## ${block.text}`
        case 'subheading':
            return `### ${block.text}`
        case 'bullet':
            return `- ${block.text}`
        case 'number':
            return `${number}. ${block.text}`
        case 'todo':
            return `- [${block.checked ? 'x' : ' '}] ${block.text}`
        case 'quote':
            return `> ${block.text}`
        case 'divider':
            return '---'
        case 'code':
            return `\`\`\`${block.info ?? ''}\n${block.text}\n\`\`\``
        case 'text':
            return block.text
    }
}

// Items of one list, and the lines of one quote, stay on consecutive lines; every other block stands apart.
const LINE_KINDS = new Set<BlockKind>(['bullet', 'number', 'todo', 'quote'])

export function markdownOf(blocks: readonly Block[]): string {
    let out = ''
    let number = 0
    blocks.forEach((block, index) => {
        number = block.kind === 'number' ? (blocks[index - 1]?.kind === 'number' ? number + 1 : 1) : 0
        const previous = blocks[index - 1]
        if (index > 0) out += previous && LINE_KINDS.has(previous.kind) && previous.kind === block.kind ? '\n' : '\n\n'
        out += lineOf(block, number)
    })
    return out
}
