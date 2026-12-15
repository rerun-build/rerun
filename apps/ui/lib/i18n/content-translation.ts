import { createHash } from 'node:crypto'

// What translates the content stored in English (the changelog's announcements, the blog's posts)
// into the other languages, when it is saved.
export const CONTENT_TRANSLATION_MODEL = 'anthropic/claude-sonnet-5.5'

export const linkTargetsOf = (markdown: string) => [...markdown.matchAll(/\]\(\s*<?([^)\s>]+)/g)].map(match => match[1]).sort()

/** The hash of the text a translation was made from: a translation whose hash differs is outdated. */
export function contentSourceHash(values: unknown[]): string {
    return createHash('sha256').update(JSON.stringify(values)).digest('hex').slice(0, 16)
}
