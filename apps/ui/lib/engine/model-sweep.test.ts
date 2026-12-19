import { describe, expect, it } from 'vitest'

import type { AiModelRow } from './model-discovery'
import { catalogPatchFor, cliListedModels, cliSeenRows, renamedModelPins, retirementsFor } from './model-sweep'

const BOOTSTRAP = '2026-12-19T06:20:00.000Z'
const NOW = '2026-12-21T06:30:00.000Z'

function row(provider: string, modelId: string, extra: Partial<AiModelRow> = {}): AiModelRow {
    return { provider, model_id: modelId, name: null, context_window: null, input_price_per_million: null, output_price_per_million: null, source: 'models_dev', baseline: false, first_seen_at: '2026-12-20T06:20:00.000Z', last_seen_at: NOW, missing_runs: 0, retired_at: null, successor_id: null, retirement_reported_at: null, ...extra }
}

const openai = { id: 'oa', provider: 'openai' as const, models: ['gpt-6-sol'], extraModels: [], modelWindows: undefined, catalogSyncedAt: undefined }
const ROWS = [row('openai', 'gpt-7-sol', { context_window: 922_000 }), row('openai', 'gpt-5.5', { baseline: true, first_seen_at: BOOTSTRAP }), row('anthropic', 'claude-opus-6')]

describe('catalogPatchFor', () => {
    it('switches on, at the end of the list, what was discovered after the first run, with its window', () => {
        expect(catalogPatchFor(openai, ROWS, BOOTSTRAP, NOW)).toEqual({ models: ['gpt-6-sol', 'gpt-7-sol'], modelWindows: { 'gpt-7-sol': 922_000 }, catalogSyncedAt: NOW })
    })

    it('never switches back on a model a member switched off after the last sweep', () => {
        const swept = { ...openai, modelWindows: { 'gpt-7-sol': 922_000 }, catalogSyncedAt: '2026-12-20T07:00:00.000Z' }
        expect(catalogPatchFor(swept, ROWS, BOOTSTRAP, NOW)).toBeNull()
    })

    it('leaves Rerun, OpenCode and the custom endpoints to their own catalogues', () => {
        expect(catalogPatchFor({ ...openai, id: 'rerun', provider: 'rerun' }, ROWS, BOOTSTRAP, NOW)).toBeNull()
        expect(catalogPatchFor({ ...openai, provider: 'opencode' }, ROWS, BOOTSTRAP, NOW)).toBeNull()
        expect(catalogPatchFor({ ...openai, provider: 'custom' }, ROWS, BOOTSTRAP, NOW)).toBeNull()
    })

    it('marks a connection swept even when nothing new came, so the next model is told apart', () => {
        expect(catalogPatchFor({ ...openai, provider: 'google' }, ROWS, BOOTSTRAP, NOW)).toEqual({ models: ['gpt-6-sol'], modelWindows: {}, catalogSyncedAt: NOW })
    })
})

describe('catalogPatchFor, past the first sweep', () => {
    it('switches on a model a CLI first listed in the very sweep that last synced the connection', () => {
        const swept = { ...openai, catalogSyncedAt: NOW }
        expect(catalogPatchFor(swept, [row('openai', 'gpt-7-sol', { source: 'cli', first_seen_at: NOW })], BOOTSTRAP, NOW)?.models).toEqual(['gpt-6-sol', 'gpt-7-sol'])
    })

    it('gives its window to a model known before the discovery that a member added by hand', () => {
        const router = { ...openai, id: 'or', provider: 'openrouter' as const, models: [], extraModels: ['qwen/qwen3.5-coder'], catalogSyncedAt: NOW }
        const known = row('openrouter', 'qwen/qwen3.5-coder', { source: 'openrouter', baseline: true, context_window: 256_000 })
        expect(catalogPatchFor(router, [known], BOOTSTRAP, NOW)?.modelWindows).toEqual({ 'qwen/qwen3.5-coder': 256_000 })
    })
})

describe('the models the CLIs list', () => {
    const cli = (models: string[]) => ({ models, version: '0.179.0', outdated: false, capturedAt: NOW })

    it("keeps what a subscription's CLI lists, and only a subscription's", () => {
        expect(cliListedModels([{ provider: 'codex', cliModels: cli(['gpt-6-sol', 'gpt-7-sol']) }, { provider: 'openai', cliModels: cli(['gpt-9']) }, { provider: 'kimi', cliModels: null }])).toEqual([
            { provider: 'codex', modelId: 'gpt-6-sol' },
            { provider: 'codex', modelId: 'gpt-7-sol' },
        ])
    })

    it('start a provider on what its CLI lists the first time, and offer the first model a later CLI brings', () => {
        const first = cliSeenRows([{ provider: 'codex', modelId: 'gpt-6-sol' }], [], NOW)
        expect(first).toEqual([expect.objectContaining({ provider: 'codex', model_id: 'gpt-6-sol', source: 'cli', baseline: true })])

        const later = cliSeenRows([{ provider: 'codex', modelId: 'gpt-6-sol' }, { provider: 'codex', modelId: 'gpt-7-sol' }], first as AiModelRow[], NOW)
        expect(later).toEqual([expect.objectContaining({ model_id: 'gpt-7-sol', baseline: false })])
    })
})

describe('retirements on a box', () => {
    const retirements = [{ provider: 'google' as const, from: 'gemini-4-argon', to: 'gemini-4-carbon' }]

    it('are those of the providers it holds', () => {
        expect(retirementsFor([{ provider: 'openai' }], retirements)).toEqual([])
        expect(retirementsFor([{ provider: 'google' }], retirements)).toEqual(retirements)
    })

    it("move a member's pins on a connection of that provider only", () => {
        const providerOf = (id: string) => ({ g: 'google', or: 'openrouter' })[id]
        const pins = [
            { connectionId: 'g', model: 'gemini-4-argon' },
            { connectionId: 'or', model: 'gemini-4-argon' },
        ]
        expect(renamedModelPins(pins, providerOf, retirements)).toEqual([{ connectionId: 'g', model: 'gemini-4-carbon' }, pins[1]])
        expect(renamedModelPins([pins[1]!], providerOf, retirements)).toBeNull()
    })
})
