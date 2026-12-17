import { decodeEntities } from '@rerun/contracts'

const TITLE = /<title[^>]*>([\s\S]*?)<\/title>/i
const MAX_TITLE_LENGTH = 120

export function htmlTitle(html: string): string | null {
    const raw = TITLE.exec(html)?.[1]
    if (!raw) return null
    const title = decodeEntities(raw).replace(/\s+/g, ' ').trim()
    return title ? title.slice(0, MAX_TITLE_LENGTH) : null
}
