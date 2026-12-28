import { describe, expect, it } from 'vitest'
import type { PromptContext } from '../context.js'
import { grokSearchSection } from './grok-search.js'

const render = (provider: string, web: boolean, paidDataShown = true) => grokSearchSection({ provider, tools: { web }, paidDataShown } as unknown as PromptContext)

describe('grokSearchSection', () => {
    it('sends a Grok run with the web to its own X search first, and says what to do without it', () => {
        const note = render('grok', true)
        expect(note).toMatch(/^<grok_search>\n/)
        expect(note).toContain('Use them first for anything on X, before paid_data or a connected X app')
        expect(note).toContain('If you have no X search, say in one line that this Grok account does not include it')
    })

    it('names only the X app when paid data is not offered', () => {
        expect(render('grok', true, false)).not.toContain('paid_data')
    })

    it('is left out of another provider, and of a Grok coworker without the web', () => {
        expect(render('codex', true)).toBe('')
        expect(render('grok', false)).toBe('')
    })
})
