import { describe, expect, it } from 'vitest'
import { brainPageMarkdown } from './brain.js'

describe('a page of the Brain as a Markdown file', () => {
    it('opens on its title, then keeps its tables and diagrams as they are', () => {
        const content = '| Plan | Price |\n| --- | --- |\n| Pro | 20 |\n\n```mermaid\nflowchart LR\n    A --> B\n```'
        expect(brainPageMarkdown({ title: 'Pricing', content })).toBe(`# Pricing\n\n${content}\n`)
    })

    it('does not write the title twice when the page already opens on it', () => {
        expect(brainPageMarkdown({ title: 'Pricing', content: '# Pricing\n\nPro is 20.' })).toBe('# Pricing\n\nPro is 20.\n')
    })

    it('keeps the title of an empty page, and the body of an untitled one', () => {
        expect(brainPageMarkdown({ title: ' Pricing ', content: '  ' })).toBe('# Pricing\n')
        expect(brainPageMarkdown({ title: '', content: 'Pro is 20.' })).toBe('Pro is 20.\n')
    })
})
