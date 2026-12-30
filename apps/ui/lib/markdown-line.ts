const LINE_BREAK = /[\n\r\u2028\u2029]/
const SPACE = /\s/
const OPENING_HASHES = /^(#{1,6})\s+/
const LINK_TARGET_START = /\(https?:\/\//y
const LINK_TARGET_STOP = /[\s)]/g

const isSpace = (char: string) => SPACE.test(char)

// Reserved by the Telegram and Slack converters for their own placeholders: never part of their input.
const CONTROL_SENTINELS = /[\u0000-\u0003]/g

export function stripControlSentinels(text: string): string {
    return text.replace(CONTROL_SENTINELS, '')
}

export type AtxHeading = { level: number; text: string }

// `## Title ##` read as `/^(#{1,6})\s+(.+?)\s*#*$/` reads it (`\s*#*\s*$` with `spacesAfterHashes`):
// the text stops before the closing hashes and the spaces around them, found from the end of the line.
export function atxHeading(line: string, { spacesAfterHashes = false } = {}): AtxHeading | null {
    const opening = OPENING_HASHES.exec(line)
    if (!opening) return null
    const level = opening[1].length
    const rest = line.slice(opening[0].length)
    if (!rest) {
        const spaces = opening[0].slice(level)
        for (let index = spaces.length - 1; index >= 1; index--) if (!LINE_BREAK.test(spaces[index])) return { level, text: spaces[index] }
        return null
    }
    let end = rest.length
    if (spacesAfterHashes) while (end > 0 && isSpace(rest[end - 1])) end--
    while (end > 0 && rest[end - 1] === '#') end--
    while (end > 0 && isSpace(rest[end - 1])) end--
    const text = rest.slice(0, Math.max(1, end))
    return LINE_BREAK.test(text) ? null : { level, text }
}

// Every `[label](https://…)` of a line, an image's `![alt](https://…)` included, as `render` writes it.
// Every `[` before the same `]` shares what follows that `]`, so each `]` and each address is read once.
export function replaceMarkdownLinks(line: string, render: (label: string, url: string) => string): string {
    let out = ''
    let copied = 0
    let stop = -1
    let open = line.indexOf('[')
    while (open !== -1) {
        const close = line.indexOf(']', open + 1)
        if (close === -1) break
        LINK_TARGET_START.lastIndex = close + 1
        if (LINK_TARGET_START.test(line)) {
            const address = LINK_TARGET_START.lastIndex
            if (stop < address) {
                LINK_TARGET_STOP.lastIndex = address
                stop = LINK_TARGET_STOP.exec(line)?.index ?? line.length
            }
            if (stop > address && line[stop] === ')') {
                const start = open > copied && line[open - 1] === '!' ? open - 1 : open
                out += line.slice(copied, start) + render(line.slice(open + 1, close), line.slice(close + 2, stop))
                copied = stop + 1
                open = line.indexOf('[', copied)
                continue
            }
        }
        open = line.indexOf('[', close + 1)
    }
    return out + line.slice(copied)
}

// Every span of a line opened and closed by one of `marks` (two characters each), as
// `(\*\*|__)(?=\S)(.+?)(?<=\S)\1` finds them: the text starts and ends on a non-blank and closes at the
// first same mark after a non-blank, on the same line. Closings and line breaks are listed once, then
// each opening looks its closing up rather than reading the rest of the line.
export function replaceEmphasis(line: string, marks: string[], render: (text: string) => string): string {
    const closings = new Map(marks.map(mark => [mark, { at: [] as number[], next: 0 }]))
    const breaks = { at: [] as number[], next: 0 }
    for (let index = 0; index < line.length; index++) {
        if (LINE_BREAK.test(line[index])) breaks.at.push(index)
        if (index > 0 && !isSpace(line[index - 1])) for (const mark of marks) if (line.startsWith(mark, index)) closings.get(mark)!.at.push(index)
    }
    const firstFrom = (list: { at: number[]; next: number }, from: number) => {
        while (list.next < list.at.length && list.at[list.next] < from) list.next++
        return list.at[list.next] ?? -1
    }
    let out = ''
    let copied = 0
    for (let index = 0; index < line.length; index++) {
        if (line[index + 2] === undefined || isSpace(line[index + 2])) continue
        for (const mark of marks) {
            if (!line.startsWith(mark, index)) continue
            const close = firstFrom(closings.get(mark)!, index + 3)
            const lineBreak = firstFrom(breaks, index + 2)
            if (close === -1 || (lineBreak !== -1 && lineBreak < close)) continue
            out += line.slice(copied, index) + render(line.slice(index + 2, close))
            copied = close + 2
            index = copied - 1
            break
        }
    }
    return out + line.slice(copied)
}
