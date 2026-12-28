import { describe, expect, it } from 'vitest'

import { runTitlePrompt } from './generate-run-title'

describe('runTitlePrompt', () => {
    // Several hosts never show the model the schema's descriptions: they titled runs "Weekly report".
    it('says the rules of both fields itself', () => {
        const prompt = runTitlePrompt('Lyon prospecting', 'I emailed 8 bakeries.', false)
        expect(prompt).toContain('at most 8 words')
        expect(prompt).toContain('"nothingToReport": true only when')
        expect(prompt).toContain('Write it in the language the report is written in')
        expect(prompt).toContain('Report:\nI emailed 8 bakeries.')
    })

    it('asks what went wrong for a failed run', () => {
        const prompt = runTitlePrompt('Backup', 'Usage limit reached.', true)
        expect(prompt).toContain('just failed')
        expect(prompt).toContain('Error:\nUsage limit reached.')
    })
})
