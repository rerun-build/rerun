import { describe, expect, it } from 'vitest'
import { antigravityQuotaGroup, antigravitySeesImages } from './antigravity.js'
import { DEFAULT_CONNECTION_MODELS } from './connection-models.js'
import { modelContextWindow, modelLabel } from './models.js'
import { reasoningEffortsOf } from './reasoning-effort.js'

describe('Gemini Helium on a Google AI plan', () => {
    it('is named, offered to every new connection after the default, and metered with Gemini', () => {
        expect(modelLabel('agy/gemini-helium')).toBe('Gemini Helium')
        expect(DEFAULT_CONNECTION_MODELS.antigravity.slice(0, 2)).toEqual(['agy/gemini-4-hydrogen', 'agy/gemini-helium'])
        expect(antigravityQuotaGroup('agy/gemini-helium')).toBe('gemini')
        expect(antigravitySeesImages('agy/gemini-helium')).toBe(true)
    })

    it('goes from Low to Extra high, inside the window Rerun keeps under Antigravity’s own compaction', () => {
        expect(reasoningEffortsOf('antigravity', 'agy/gemini-helium')).toEqual(['low', 'medium', 'high', 'xhigh'])
        expect(modelContextWindow('agy/gemini-helium', 'antigravity')).toBe(500_000)
    })
})
