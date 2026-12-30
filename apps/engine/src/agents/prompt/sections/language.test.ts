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

    it('names Serbian with the script of the app', () => {
        expect(render('sr')).toContain('and failing that Serbian (Cyrillic), the language of this workspace')
    })

    it("writes a message to a coworker in the user's language, never in that of its notes", () => {
        expect(render('fr')).toContain('A message you send to another coworker with call_agent is read by the people here: write it in the language you write to the user in, never in that of your notes or of your instructions.')
        expect(render(undefined)).toContain('write it in the language you write to the user in, never in that of your notes or of your instructions.')
    })

    it("answers a coworker in its message's language, and one in English in the workspace's", () => {
        expect(render('fr')).toContain('Answer a message a coworker sent you in the language it is written in, except one in English, the language of your instructions: answer that one in French, the language of this workspace.')
        for (const language of [undefined, 'en', 'en-GB']) {
            const note = render(language)
            expect(note).toContain('Answer a message a coworker sent you in the language it is written in.')
            expect(note).not.toContain('except one in English')
        }
    })

    it('keeps the plain note for a language tag it cannot read', () => {
        expect(render('not a language')).toBe(render(null))
    })
})
