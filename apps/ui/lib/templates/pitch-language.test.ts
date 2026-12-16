import { generateObject } from 'ai'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { hasOpenRouterKey } from '@/lib/ai/openrouter'

import { templatePitchIn } from './pitch-language'

vi.mock('ai', () => ({ generateObject: vi.fn() }))
vi.mock('@/lib/ai/openrouter', () => ({ hasOpenRouterKey: vi.fn(() => true), openrouter: vi.fn(() => 'model') }))

const PITCH = { title: 'Compile a daily news digest and send it via Gmail', line: 'Ranks and summarises your sources every morning' }

describe('templatePitchIn', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        vi.mocked(hasOpenRouterKey).mockReturnValue(true)
    })

    it('keeps the English of the catalogue for an English email, without asking a model', async () => {
        expect(await templatePitchIn(PITCH, 'en')).toEqual(PITCH)
        expect(generateObject).not.toHaveBeenCalled()
    })

    it('gives the title and the line in the language of the email, without a trailing period', async () => {
        vi.mocked(generateObject).mockResolvedValue({ object: { title: 'Un résumé de l’actu chaque matin, envoyé par Gmail', line: 'Il trie et résume vos sources chaque matin.' } } as never)
        expect(await templatePitchIn(PITCH, 'fr')).toEqual({ title: 'Un résumé de l’actu chaque matin, envoyé par Gmail', line: 'Il trie et résume vos sources chaque matin' })
    })

    it('gives nothing when it cannot translate, so the email never mixes two languages', async () => {
        vi.mocked(generateObject).mockRejectedValue(new Error('timeout'))
        vi.spyOn(console, 'error').mockImplementation(() => {})
        expect(await templatePitchIn(PITCH, 'fr')).toBeNull()
        vi.mocked(hasOpenRouterKey).mockReturnValue(false)
        expect(await templatePitchIn(PITCH, 'de')).toBeNull()
    })
})
