import { BRAIN_SLUG_RE } from '@rerun/contracts'

const WIKILINK = /\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|[^\]\n]*)?\]\]/g

// Code is quoted, not prose: a Mermaid diagram's `A[[step]]` or a `[[slug]]` shown as an example
// links nowhere, as the page's editor already reads it.
const CODE = /^ {0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^ {0,3}\1[^\n]*$|(?![\s\S]))|`[^`\n]+`/gm

// Obsidian syntax: [[slug]], [[slug|label]] and [[slug#heading]] all point at the page `slug`.
// A target that is not a valid slug is someone's prose in brackets, not a link.
export function parseLinks(content: string, self?: string): string[] {
    const found = new Set<string>()
    for (const match of content.replace(CODE, '').matchAll(WIKILINK)) {
        const target = match[1].trim().toLowerCase()
        if (target !== self && BRAIN_SLUG_RE.test(target)) found.add(target)
    }
    return [...found]
}
