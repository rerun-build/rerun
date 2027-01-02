// `bare`: a code block, a table or a diagram already draws its own frame, so it sits in the stack
// full width instead of inside a bubble. `media`: an image alone is its own frame too, at its own
// width.
export type BubbleFrame = 'bubble' | 'bare' | 'media'
// `afterRule`: a horizontal rule stood before it. The gap between two bubbles says it; an answer written
// without bubbles draws the rule.
export type MessageBubble = { markdown: string; frame: BubbleFrame; afterRule?: true }

type BlockKind = 'heading' | 'bare' | 'media' | 'rule' | 'text' | 'unsettled'

const IMAGES_ONLY = /^(!\[[^\]\n]*\]\([^)\n]*\)\s*)+$/

const DELIMITER_CELL = /^:?-+:?$/

// A table's delimiter row (`| --- | :-: |`): cells of dashes between pipes, the outer pipes optional,
// blanks around each cell.
export function isTableDelimiterRow(line: string): boolean {
    let row = line.trim()
    if (row.startsWith('|')) row = row.slice(1)
    if (row.endsWith('|')) row = row.slice(0, -1)
    return row.split('|').every(cell => DELIMITER_CELL.test(cell.trim()))
}

// The first characters of a heading, a fence, a rule, a math block or an image while they stream in:
// read as text, they would join the bubble before them for a character or two, then leave it. Tested
// on the block without its trailing blanks.
const UNSETTLED_START = /^ {0,3}(#{1,6}|`{1,2}|~{1,2}|\$|[-*_]( *[-*_])?|!(\[[^\]\n]*(\](\([^)\n]*)?)?)?)$/

// The first characters of a delimiter row: a pipe, a colon, or both, between blanks.
const isDelimiterRowStart = (line: string) => ['', '|', ':', '|:'].includes(line.replace(/\s+/g, ''))

function kindOf(block: string, streamedLast: boolean): BlockKind {
    const head = block.replace(/^\n+/, '')
    if (streamedLast && UNSETTLED_START.test(head.trimEnd())) return 'unsettled'
    const firstLine = head.split('\n', 1)[0]
    if (/^ {0,3}#{1,6}\s/.test(firstLine)) return 'heading'
    if (/^ {0,3}(```|~~~|\$\$)/.test(firstLine) || /^( {4}|\t)/.test(firstLine)) return 'bare'
    const secondLine = head.split('\n')[1]
    if (firstLine.includes('|') && secondLine !== undefined && isTableDelimiterRow(secondLine)) return 'bare'
    if (streamedLast && /^ {0,3}\|/.test(firstLine) && (secondLine === undefined || isDelimiterRowStart(secondLine))) return 'bare'
    if (/^ {0,3}([-*_])( *\1){2,} *$/.test(head.trimEnd())) return 'rule'
    if (IMAGES_ONLY.test(head.trim())) return 'media'
    return 'text'
}

/**
 * Groups the markdown blocks of an assistant answer into the bubbles of a stack, one per section, so a
 * long reply reads in a few bubbles instead of one per paragraph. The blocks come from a markdown block
 * splitter (Streamdown's on the web, the same algorithm on mobile), so a cut never lands inside a list,
 * a table or a code fence. A heading opens a new bubble unless it sits right under another heading; a
 * code block, a table, a diagram or an image keeps its own frame; a horizontal rule closes the bubble
 * before it. Safe on a half-streamed answer: a bubble only ever grows, and the last block waits until
 * its first characters say what it is.
 */
export function bubblesOfBlocks(blocks: string[]): MessageBubble[] {
    let lastIndex = blocks.length - 1
    while (lastIndex >= 0 && !blocks[lastIndex].trim()) lastIndex--
    const bubbles: { blocks: string[]; frame: BubbleFrame; endsOnHeading: boolean; afterRule: boolean }[] = []
    let afterRule = false
    for (let i = 0; i <= lastIndex; i++) {
        const block = blocks[i]
        if (!block.trim()) continue
        const kind = kindOf(block, i === lastIndex)
        if (kind === 'unsettled') continue
        const last = bubbles.at(-1)
        if (kind === 'rule') {
            afterRule = true
            continue
        }
        const frame: BubbleFrame = kind === 'bare' || kind === 'media' ? kind : 'bubble'
        const joins = kind !== 'heading' || !!last?.endsOnHeading
        if (frame === 'bubble' && last?.frame === 'bubble' && !afterRule && joins) {
            last.blocks.push(block)
            last.endsOnHeading = kind === 'heading'
            continue
        }
        bubbles.push({ blocks: [block], frame, endsOnHeading: kind === 'heading', afterRule })
        afterRule = false
    }
    return bubbles.map(bubble => ({ markdown: bubble.blocks.map(block => block.replace(/^\n+/, '').trimEnd()).join('\n\n'), frame: bubble.frame, ...(bubble.afterRule && { afterRule: true as const }) }))
}
