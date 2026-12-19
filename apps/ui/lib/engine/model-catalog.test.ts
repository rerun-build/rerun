import { describe, expect, it } from 'vitest'

import { discoveredContextWindow, rememberCatalogUpdates } from './discovered-windows'
import { buildCatalogUpdates, withCatalogUpdate } from './model-catalog'
import type { AiModelRow } from './model-discovery'
import { catalogFor } from './models'

const NOW = Date.parse('2026-12-19T08:00:00.000Z')

function row(provider: string, modelId: string, extra: Partial<AiModelRow> = {}): AiModelRow {
    return { provider, model_id: modelId, name: null, context_window: null, input_price_per_million: null, output_price_per_million: null, source: 'models_dev', baseline: false, first_seen_at: '2026-12-18T06:20:00.000Z', last_seen_at: '2026-12-19T06:20:00.000Z', missing_runs: 0, retired_at: null, successor_id: null, retirement_reported_at: null, ...extra }
}

describe('buildCatalogUpdates', () => {
    it('adds what the code does not name, newest first, and lists what retired', () => {
        const updates = buildCatalogUpdates(
            [
                row('openai', 'gpt-7-sol', { name: 'GPT-7 Sol', context_window: 922_000 }),
                row('openai', 'gpt-7-nova', { first_seen_at: '2026-11-01T00:00:00.000Z' }),
                row('openai', 'gpt-6-sol', { baseline: true }),
                row('openai', 'gpt-5.4', { retired_at: '2026-12-19T06:20:00.000Z', successor_id: 'gpt-5.6-sol' }),
                row('openai', 'gpt-4o', { baseline: true }),
            ],
            NOW,
        )
        expect(updates.get('openai')).toEqual({
            added: [
                { id: 'gpt-7-sol', label: 'GPT-7 Sol', contextWindow: 922_000, isNew: true },
                { id: 'gpt-7-nova', label: 'Gpt 7 Nova', contextWindow: null, isNew: false },
            ],
            retired: ['gpt-5.4'],
        })
    })

    it('never adds a model the code already names', () => {
        expect(buildCatalogUpdates([row('openai', 'gpt-6-sol')], NOW).get('openai')?.added ?? []).toEqual([])
    })
})

describe('withCatalogUpdate', () => {
    it("offers the code's models without the retired ones, then the discovered ones", () => {
        const code = catalogFor('openai').models
        const offered = withCatalogUpdate(code, { added: [{ id: 'gpt-7-sol', label: 'GPT-7 Sol', contextWindow: 922_000, isNew: true }], retired: ['gpt-5.4'] })
        expect(offered.map(model => model.id)).toEqual([...code.map(model => model.id).filter(id => id !== 'gpt-5.4'), 'gpt-7-sol'])
        expect(offered.at(-1)).toEqual({ id: 'gpt-7-sol', label: 'GPT-7 Sol', isNew: true })
    })
})

describe('discoveredContextWindow', () => {
    it('reads the window a loaded connection carries for a discovered model', () => {
        rememberCatalogUpdates([{ catalogUpdate: { added: [{ id: 'gpt-7-sol', label: 'GPT-7 Sol', contextWindow: 922_000, isNew: true }], retired: [] } }])
        expect(discoveredContextWindow('gpt-7-sol')).toBe(922_000)
        expect(discoveredContextWindow('gpt-unknown')).toBeUndefined()
    })
})
