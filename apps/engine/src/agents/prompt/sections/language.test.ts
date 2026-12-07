import { describe, expect, it } from 'vitest'
import type { PromptContext } from '../context.js'
import { languageSection } from './language.js'

const render = (language: string | null | undefined, conversational = true) => languageSection({ agent: { config: { language } }, conversational } as unknown as PromptContext)

describe('languageSection', () => {
    it('is left out of a sub-coworker, which never talks to a person', () => {
        expect(render('fr', false)).toBe('')
    })

    it("falls back on the instruction's language when the workspace has none", () => {
        const note = render(undefined)
        expect(note).toMatch(/^<language>\n/)
        expect(note).toContain('and failing that the language its instruction is written in.')
    })

    it("names the workspace's language as the last resort", () => {
        const note = render('fr')
        expect(note).toContain('and failing that French, the language of this workspace, whatever language the instruction is written in.')
        expect(note).not.toContain('the language its instruction is written in.')
    })

    it('keeps the plain note for a language tag it cannot read', () => {
        expect(render('not a language')).toBe(render(null))
    })
})
