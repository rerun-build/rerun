// Plain text out of a page or a mail written in HTML, for a model or a summary to read: `htmlToText` keeps
// paragraphs and list items on their own lines, `stripHtml` flattens everything onto one line and leaves
// the entities as written.

const ENTITIES: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    rsquo: '’',
    lsquo: '‘',
    rdquo: '”',
    ldquo: '“',
    laquo: '«',
    raquo: '»',
    hellip: '…',
    ndash: '–',
    mdash: '—',
    euro: '€',
    eacute: 'é',
    egrave: 'è',
    ecirc: 'ê',
    agrave: 'à',
    acirc: 'â',
    ccedil: 'ç',
    ocirc: 'ô',
    ucirc: 'û',
    icirc: 'î',
}

export function decodeEntities(text: string): string {
    return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code: string) => {
        if (code[0] === '#') {
            const point = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
            return Number.isFinite(point) && point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity
        }
        return ENTITIES[code.toLowerCase()] ?? entity
    })
}

// The tags are read with indexOf, never with a pattern tried again from every `<`: a mail or a page has
// no size limit, and a run of unclosed tags would then cost the square of its length.

// Only A-Z change, as the `i` flag does for an ASCII pattern: every index stays the one of `text`.
const asciiLowerCase = (text: string) => text.replace(/[A-Z]+/g, letters => letters.toLowerCase())

const isWordCharacter = (code: number) => (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95

// `text.replace(/<[^>]+>/g, by)`.
function replaceTags(text: string, by: string): string {
    let out = ''
    let kept = 0
    let open = text.indexOf('<')
    while (open >= 0) {
        const close = text.indexOf('>', open + 1)
        if (close < 0) break
        if (close === open + 1) {
            open = text.indexOf('<', close)
            continue
        }
        out += text.slice(kept, open) + by
        kept = close + 1
        open = text.indexOf('<', kept)
    }
    return out + text.slice(kept)
}

// `text.replace(/<li[^>]*>/gi, by)`, for an opening such as `<li`.
function replaceOpenings(text: string, opening: string, by: string): string {
    const lower = asciiLowerCase(text)
    let out = ''
    let kept = 0
    let open = lower.indexOf(opening)
    while (open >= 0) {
        const close = lower.indexOf('>', open + opening.length)
        if (close < 0) break
        out += text.slice(kept, open) + by
        kept = close + 1
        open = lower.indexOf(opening, kept)
    }
    return out + text.slice(kept)
}

// Each element of `names` with its content: `/<(head|script|style)\b[^>]*>[\s\S]*?<\/\1>/gi` when `wholeTag`,
// `/<script[\s\S]*?<\/script>/gi` otherwise. A name with no closing tag left after it is not looked for again.
function withoutElements(text: string, names: readonly string[], wholeTag: boolean): string {
    const lower = asciiLowerCase(text)
    const unclosed = new Set<string>()
    let out = ''
    let kept = 0
    let open = lower.indexOf('<')
    while (open >= 0) {
        const name = names.find(candidate => lower.startsWith(candidate, open + 1) && !(wholeTag && isWordCharacter(lower.charCodeAt(open + 1 + candidate.length))))
        let end = -1
        if (name && !unclosed.has(name)) {
            const afterName = open + 1 + name.length
            const tagEnd = wholeTag ? lower.indexOf('>', afterName) : afterName - 1
            if (tagEnd < 0) break
            const closing = lower.indexOf(`</${name}>`, tagEnd + 1)
            if (closing < 0) unclosed.add(name)
            else end = closing + name.length + 3
        }
        if (end < 0) {
            open = lower.indexOf('<', open + 1)
            continue
        }
        out += text.slice(kept, open)
        kept = end
        open = lower.indexOf('<', end)
    }
    return out + text.slice(kept)
}

// A web link as the reader of a plain text mail needs it: its label, then the address it opens.
function spellOutLink(href: string, inner: string): string {
    const label = replaceTags(inner, '').trim()
    if (!/^https?:\/\//i.test(href)) return inner
    return !label || label === href ? href : `${inner} (${href})`
}

const HREF = /\bhref\s*=\s*(["'])/gi
const LINE_BREAK = /[\n\r\u2028\u2029]/g

type Href = { start: number; valueStart: number; valueEnd: number }

// Every `href=` whose quoted value closes on its line, as `(["'])(.*?)\1` reads it.
function closedHrefs(html: string): Href[] {
    const hrefs: Href[] = []
    const nextQuote: Record<string, number> = { '"': -1, "'": -1 }
    let nextBreak = -1
    for (const match of html.matchAll(HREF)) {
        const quote = match[1]
        const valueStart = match.index + match[0].length
        if (nextQuote[quote] < valueStart) nextQuote[quote] = html.indexOf(quote, valueStart)
        if (nextBreak < valueStart) {
            LINE_BREAK.lastIndex = valueStart
            nextBreak = LINE_BREAK.exec(html)?.index ?? html.length
        }
        const valueEnd = nextQuote[quote]
        if (valueEnd >= 0 && valueEnd < nextBreak) hrefs.push({ start: match.index, valueStart, valueEnd })
    }
    return hrefs
}

// `html.replace(/<a\b[^>]*?\bhref\s*=\s*(["'])(.*?)\1[^>]*>([\s\S]*?)<\/a>/gi, …)`: the first closed href
// before the opening tag's first `>`, the tag ending on the `>` after its value, the label up to `</a>`.
function spellOutLinks(html: string): string {
    const lower = asciiLowerCase(html)
    const lastClosing = lower.lastIndexOf('</a>')
    if (lastClosing < 0) return html
    const hrefs = closedHrefs(html)
    const tagEnds = new Map<number, number>()
    let out = ''
    let kept = 0
    let next = 0
    let firstClose = -1
    let open = lower.indexOf('<a')
    while (open >= 0) {
        if (isWordCharacter(lower.charCodeAt(open + 2))) {
            open = lower.indexOf('<a', open + 1)
            continue
        }
        if (firstClose < open) firstClose = lower.indexOf('>', open + 2)
        if (firstClose < 0) break
        while (next < hrefs.length && hrefs[next].start < open + 2) next++
        const href = hrefs[next]
        let closing = -1
        let tagEnd = -1
        if (href && href.start < firstClose) {
            tagEnd = tagEnds.get(next) ?? lower.indexOf('>', href.valueEnd + 1)
            if (tagEnd < 0) break
            tagEnds.set(next, tagEnd)
            if (tagEnd < lastClosing) closing = lower.indexOf('</a>', tagEnd + 1)
        }
        if (!href || closing < 0) {
            open = lower.indexOf('<a', open + 1)
            continue
        }
        out += html.slice(kept, open) + spellOutLink(html.slice(href.valueStart, href.valueEnd), html.slice(tagEnd + 1, closing))
        kept = closing + 4
        open = lower.indexOf('<a', kept)
    }
    return out + html.slice(kept)
}

export function htmlToText(html: string, options: { links?: boolean } = {}): string {
    const withLinks = options.links ? spellOutLinks(html) : html
    const withoutHidden = withoutElements(withLinks, ['head', 'script', 'style'], true).replace(/<br\s*\/?>/gi, '\n')
    const lines = replaceOpenings(withoutHidden, '<li', '\n- ')
        .replace(/<\/t[dh]>/gi, ' ')
        .replace(/<\/(p|div|ul|ol|h[1-6]|tr|table|section)>/gi, '\n')
    // A run of blanks is one space by the time the line breaks are trimmed.
    return decodeEntities(replaceTags(lines, ''))
        .replace(/[ \t\u00a0]+/g, ' ')
        .replace(/ ?\n ?/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
}

export function stripHtml(html: string): string {
    return replaceTags(withoutElements(withoutElements(html, ['script'], false), ['style'], false), ' ')
        .replace(/\s+/g, ' ')
        .trim()
}
