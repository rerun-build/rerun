// The attributes of a block the hub writes into a message (a quote, the end of a job). Builds already
// in people's hands read them back by undoing exactly these two, so `<` and `>` stay as they are.
export const escapeMarkerAttribute = (value: string) => value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
export const unescapeMarkerAttribute = (value: string) => value.replaceAll('&quot;', '"').replaceAll('&amp;', '&')

export type OpeningTag = { start: number; attributes: string; end: number }

const QUOTE = 34
const CLOSE = 62

/**
 * The leftmost `<name …>` opening tag (`open` is `'<name '`) whose closing `>` index `accepts`, read in
 * one pass. Attribute values are quoted and may hold a `>`: a `>` closes the tags opened at the same
 * parity of quotes, and of those only the leftmost one matters, since they all close on it.
 */
export function findOpeningTag(text: string, open: string, accepts: (end: number) => boolean): OpeningTag | null {
    const waiting = [-1, -1]
    let parity = 0
    let best: OpeningTag | null = null
    const first = open.charCodeAt(0)
    for (let index = 0; index < text.length; index++) {
        const code = text.charCodeAt(index)
        if (code === first && waiting[parity] < 0 && text.startsWith(open, index)) waiting[parity] = index
        if (code === QUOTE) parity ^= 1
        else if (code === CLOSE && waiting[parity] >= 0) {
            const start = waiting[parity]
            waiting[parity] = -1
            if (accepts(index) && (!best || start < best.start)) best = { start, attributes: text.slice(start + open.length, index), end: index }
        }
    }
    return best
}
