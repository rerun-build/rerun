import { DEFAULT_CONNECTION_MODELS } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import type { AiModelRow } from './model-discovery'
import { catalogPatchFor, cliListedModels, cliSeenRows, codeSeenRows, renamedModelPins, retirementsFor, type CodeModelRow } from './model-sweep'

const BOOTSTRAP = '2026-12-19T06:20:00.000Z'
const NOW = '2026-12-21T06:30:00.000Z'

function row(provider: string, modelId: string, extra: Partial<AiModelRow> = {}): AiModelRow {
    return { provider, model_id: modelId, name: null, context_window: null, input_price_per_million: null, output_price_per_million: null, source: 'models_dev', baseline: false, first_seen_at: '2026-12-20T06:20:00.000Z', last_seen_at: NOW, missing_runs: 0, retired_at: null, successor_id: null, retirement_reported_at: null, ...extra }
}

const openai = { id: 'oa', provider: 'openai' as const, models: ['gpt-6-sol'], extraModels: [], modelWindows: undefined, catalogSyncedAt: undefined, createdAt: '2026-12-01T10:00:00.000Z' }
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

describe('the models a release adds to the code', () => {
    const FIRST_SWEEP = '2026-12-30T05:20:00.000Z'
    const RELEASE_SWEEP = '2026-12-31T05:20:00.000Z'
    const LATER_SWEEP = '2027-01-01T05:20:00.000Z'
    const isAnthropic = (id: string) => (row: Pick<CodeModelRow, 'provider' | 'model_id'>) => row.provider === 'anthropic' && row.model_id === id
    // What the first sweep after this change dated, as if Opus 5.6 and Sonnet 5.6 were not in the code yet.
    const baseline = codeSeenRows([], [], FIRST_SWEEP)
    const before = baseline.filter(row => !isAnthropic('claude-opus-5-6')(row) && !isAnthropic('claude-sonnet-5-6')(row))
    const released = codeSeenRows(before, [], RELEASE_SWEEP)
    const anthropic = { id: 'an', provider: 'anthropic' as const, models: ['claude-fable-5-2', 'claude-opus-5-5'], extraModels: [], modelWindows: {}, catalogSyncedAt: '2026-12-21T06:30:00.000Z', createdAt: '2026-12-01T10:00:00.000Z' }

    it('start from what the code names the first time, switching nothing on', () => {
        expect(baseline.every(row => row.baseline && row.first_seen_at === FIRST_SWEEP)).toBe(true)
        expect(baseline.filter(row => row.provider === 'claude').map(row => row.model_id)).toEqual(DEFAULT_CONNECTION_MODELS.claude)
        expect(baseline.some(row => ['rerun', 'opencode', 'custom', 'azure', 'microsoft'].includes(row.provider))).toBe(false)
        // Opus 5.6 is not switched back on where a member switched it off after data-dir step 16.
        expect(catalogPatchFor(anthropic, [row('anthropic', 'claude-opus-5-6', { first_seen_at: '2026-12-22T05:20:00.000Z' })], BOOTSTRAP, FIRST_SWEEP, baseline)).toBeNull()
    })

    it('date only what the code adds later, as new', () => {
        expect(codeSeenRows(baseline, [], RELEASE_SWEEP)).toEqual([])
        expect(released).toEqual([
            { provider: 'anthropic', model_id: 'claude-opus-5-6', baseline: false, first_seen_at: RELEASE_SWEEP },
            { provider: 'anthropic', model_id: 'claude-sonnet-5-6', baseline: false, first_seen_at: RELEASE_SWEEP },
        ])
    })

    it('switch them on at the end of a connection created before them, in the code’s order', () => {
        const patch = catalogPatchFor(anthropic, [], BOOTSTRAP, RELEASE_SWEEP, [...before, ...[...released].reverse()])
        expect(patch).toEqual({ models: ['claude-fable-5-2', 'claude-opus-5-5', 'claude-opus-5-6', 'claude-sonnet-5-6'], modelWindows: {}, catalogSyncedAt: RELEASE_SWEEP })
    })

    it('never switch one back on once a member switched it off after the sweep that added it', () => {
        const swept = { ...anthropic, models: [...anthropic.models, 'claude-sonnet-5-6'], catalogSyncedAt: RELEASE_SWEEP }
        expect(catalogPatchFor(swept, [], BOOTSTRAP, LATER_SWEEP, [...before, ...released])).toBeNull()
    })

    it('leave alone a connection created after them, which was given them', () => {
        const created = { ...anthropic, createdAt: '2026-12-31T09:00:00.000Z', catalogSyncedAt: undefined }
        expect(catalogPatchFor(created, [], BOOTSTRAP, LATER_SWEEP, [...before, ...released])?.models).toEqual(anthropic.models)
    })

    it('keep the day the discovery offered one, so a member who switched it off since keeps it off', () => {
        const DISCOVERED = '2026-12-22T05:20:00.000Z'
        const discovered = [row('anthropic', 'claude-opus-5-6', { first_seen_at: DISCOVERED }), row('anthropic', 'claude-sonnet-5-6', { baseline: true, first_seen_at: DISCOVERED })]
        const dated = codeSeenRows(before, discovered, RELEASE_SWEEP)
        expect(dated).toEqual([
            { provider: 'anthropic', model_id: 'claude-opus-5-6', baseline: false, first_seen_at: DISCOVERED },
            { provider: 'anthropic', model_id: 'claude-sonnet-5-6', baseline: false, first_seen_at: RELEASE_SWEEP },
        ])
        const switchedOff = { ...anthropic, models: [...anthropic.models, 'claude-sonnet-5-6'], catalogSyncedAt: '2026-12-23T05:20:00.000Z' }
        expect(catalogPatchFor(switchedOff, [], BOOTSTRAP, LATER_SWEEP, [...before, ...dated])).toBeNull()
        const neverSwept = { ...anthropic, catalogSyncedAt: '2026-12-21T05:20:00.000Z' }
        expect(catalogPatchFor(neverSwept, [], BOOTSTRAP, LATER_SWEEP, [...before, ...dated])?.models).toEqual([...anthropic.models, 'claude-opus-5-6', 'claude-sonnet-5-6'])
    })

    it('never switch on one retired since, one the code dropped, nor one of another provider', () => {
        const retired = row('anthropic', 'claude-opus-5-6', { retired_at: LATER_SWEEP, successor_id: 'claude-opus-6' })
        expect(catalogPatchFor(anthropic, [retired], BOOTSTRAP, LATER_SWEEP, [...before, ...released])?.models).toEqual([...anthropic.models, 'claude-sonnet-5-6'])
        const dropped = { provider: 'anthropic', model_id: 'claude-opus-4-1', baseline: false, first_seen_at: RELEASE_SWEEP }
        expect(catalogPatchFor(anthropic, [], BOOTSTRAP, LATER_SWEEP, [...baseline, dropped])).toBeNull()
        expect(catalogPatchFor({ ...anthropic, provider: 'claude' }, [], BOOTSTRAP, LATER_SWEEP, [...before, ...released])).toBeNull()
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
