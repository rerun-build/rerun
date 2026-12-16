import { LOCALES } from '@rerun/i18n'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'

const require = createRequire(import.meta.url)

// An emoji in a subject line costs inbox placement: the subjects stay plain text in every language.
const EMOJI = /\p{Extended_Pictographic}/u

function subjectsOf(locale: string): Record<string, string> {
    const path = require.resolve(`@rerun/i18n/messages/${locale}/emails.json`)
    return (JSON.parse(readFileSync(path, 'utf8')) as { subjects: Record<string, string> }).subjects
}

describe('email subjects', () => {
    it.each(LOCALES)('carry no emoji in %s', locale => {
        const withEmoji = Object.entries(subjectsOf(locale)).filter(([, subject]) => EMOJI.test(subject))
        expect(withEmoji).toEqual([])
    })
})
