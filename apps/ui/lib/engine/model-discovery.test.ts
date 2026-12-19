import { describe, expect, it } from 'vitest'

import { OUTAGE_HOLD_RUNS, RETIRE_AFTER_MISSING_RUNS, isNewModel, isOffered, labelFromId, planDiscovery, readModelsDev, readOpenRouter, successorOf, type AiModelRow, type Listing, type Listings } from './model-discovery'

const NOW = new Date('2026-12-19T06:20:00.000Z')

const modelsDev = {
    openai: {
        models: {
            'gpt-6-sol': { id: 'gpt-6-sol', name: 'GPT-6 Sol', family: 'gpt-sol', tool_call: true, release_date: '2026-09-01', modalities: { output: ['text'] }, limit: { context: 1_050_000, input: 922_000 }, cost: { input: 2, output: 12 } },
            'gpt-7-sol': { id: 'gpt-7-sol', name: 'GPT-7 Sol', family: 'gpt-sol', tool_call: true, release_date: '2026-12-18', modalities: { output: ['text'] }, limit: { context: 1_050_000, input: 922_000 } },
            'gpt-image-3': { id: 'gpt-image-3', name: 'GPT Image 3', tool_call: false, modalities: { output: ['image'] } },
            'gpt-4o': { id: 'gpt-4o', name: 'GPT-4o', tool_call: true, status: 'deprecated', modalities: { output: ['text'] } },
        },
    },
    anthropic: { models: { 'claude-opus-5-5': { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', tool_call: true, modalities: { output: ['text'] }, limit: { context: 1_000_000 } } } },
    mistral: { models: { 'mistral-large': { id: 'mistral-large', tool_call: true, modalities: { output: ['text'] } } } },
}

const openRouter = [
    { id: 'openai/gpt-7-sol', name: 'OpenAI: GPT-7 Sol', context_length: 1_050_000, pricing: { prompt: '0.000002', completion: '0.000012' }, supported_parameters: ['tools'], created: 1_797_000_000 },
    { id: 'openai/gpt-7-sol:free', name: 'OpenAI: GPT-7 Sol (free)', supported_parameters: ['tools'] },
    { id: 'anthropic/claude-opus-5.5', name: 'Anthropic: Claude Opus 5.5', supported_parameters: ['tools'] },
    { id: 'some-lab/new-model', name: 'Some Lab: New', supported_parameters: ['tools'] },
    { id: 'openai/gpt-7-sol-search', name: 'OpenAI: Search', supported_parameters: [] },
]

const listings = (overrides: Partial<Listings> = {}): Listings => ({ modelsDev: readModelsDev(modelsDev), openRouter: readOpenRouter(openRouter), ...overrides })

function row(provider: string, modelId: string, extra: Partial<AiModelRow> = {}): AiModelRow {
    return { provider, model_id: modelId, name: null, context_window: null, input_price_per_million: null, output_price_per_million: null, source: 'models_dev', baseline: false, first_seen_at: '2026-12-01T00:00:00.000Z', last_seen_at: '2026-12-18T06:20:00.000Z', missing_runs: 0, retired_at: null, successor_id: null, retirement_reported_at: null, ...extra }
}

describe('readModelsDev', () => {
    it('keeps the models of the API providers a coworker can run, with the window their API refuses past', () => {
        const read = readModelsDev(modelsDev)
        expect(read.map(listing => `${listing.provider}:${listing.modelId}`)).toEqual(['anthropic:claude-opus-5-5', 'openai:gpt-6-sol', 'openai:gpt-7-sol'])
        expect(read.find(listing => listing.modelId === 'gpt-6-sol')).toMatchObject({ contextWindow: 922_000, inputPrice: 2, outputPrice: 12 })
    })
})

describe('readOpenRouter', () => {
    it('keeps the tool models of the authors the curated list offers, without their routing variants', () => {
        const read = readOpenRouter(openRouter)
        expect(read.map(listing => listing.modelId)).toEqual(['openai/gpt-7-sol', 'anthropic/claude-opus-5.5'])
        expect(read[0]).toMatchObject({ name: 'GPT-7 Sol', inputPrice: 2, outputPrice: 12, contextWindow: 1_050_000 })
    })
})

describe('planDiscovery', () => {
    it('marks everything the very first run sees as known, never new', () => {
        const { upserts } = planDiscovery([], listings(), NOW)
        expect(upserts.length).toBeGreaterThan(0)
        expect(upserts.every(upsert => upsert.baseline)).toBe(true)
    })

    it('offers a model first seen after the first run, at once', () => {
        const existing = [row('openai', 'gpt-6-sol', { baseline: true })]
        const { upserts } = planDiscovery(existing, listings(), NOW)
        const added = upserts.find(upsert => upsert.model_id === 'gpt-7-sol')!
        expect(added).toMatchObject({ provider: 'openai', baseline: false, first_seen_at: NOW.toISOString(), context_window: 922_000 })
        expect(isOffered({ baseline: added.baseline!, retired_at: null })).toBe(true)
    })

    it(`retires a model gone from models.dev and OpenRouter ${RETIRE_AFTER_MISSING_RUNS} runs in a row, to the newest of its line`, () => {
        const gone = row('openai', 'gpt-6.1-sol', { missing_runs: RETIRE_AFTER_MISSING_RUNS - 2 })
        const once = planDiscovery([gone], listings(), NOW)
        expect(once.upserts.find(upsert => upsert.model_id === 'gpt-6.1-sol')).toMatchObject({ missing_runs: RETIRE_AFTER_MISSING_RUNS - 1, retired_at: null })
        expect(once.retirements).toEqual([])

        const twice = planDiscovery([{ ...gone, missing_runs: RETIRE_AFTER_MISSING_RUNS - 1 }], listings(), NOW)
        expect(twice.retirements).toEqual([{ provider: 'openai', from: 'gpt-6.1-sol', to: 'gpt-7-sol' }])
        expect(twice.upserts.find(upsert => upsert.model_id === 'gpt-6.1-sol')).toMatchObject({ retired_at: NOW.toISOString(), successor_id: 'gpt-7-sol' })
    })

    it('never counts a model missing while OpenRouter still sells it', () => {
        const opus = row('anthropic', 'claude-opus-5-5', { missing_runs: 2 })
        const { upserts, retirements } = planDiscovery([opus], listings({ modelsDev: [] }), NOW)
        expect(retirements).toEqual([])
        expect(upserts.find(upsert => upsert.model_id === 'claude-opus-5-5')?.missing_runs).toBe(0)
    })

    it('counts nothing missing from a catalogue that did not answer', () => {
        const gone = row('openai', 'gpt-6.1-sol', { missing_runs: 2 })
        expect(planDiscovery([gone], listings({ modelsDev: null }), NOW).upserts).toEqual(expect.not.arrayContaining([expect.objectContaining({ model_id: 'gpt-6.1-sol' })]))
        expect(planDiscovery([gone], listings({ openRouter: null }), NOW).retirements).toEqual([])
    })

    it('reads more than a few models of one provider leaving at once as an outage, and moves none', () => {
        const leaving = ['gpt-5-a', 'gpt-5-b', 'gpt-5-c', 'gpt-5-d'].map(id => row('openai', id, { missing_runs: RETIRE_AFTER_MISSING_RUNS - 1 }))
        const { retirements, outages, upserts } = planDiscovery(leaving, listings(), NOW)
        expect(retirements).toEqual([])
        expect(outages).toEqual(['openai'])
        expect(upserts.filter(upsert => upsert.retired_at)).toEqual([])
    })

    it('tells an outage once, retires the models leaving after it, and the held ones two weeks on', () => {
        const held = ['gpt-5-a', 'gpt-5-b', 'gpt-5-c', 'gpt-5-d'].map(id => row('openai', id, { missing_runs: RETIRE_AFTER_MISSING_RUNS }))
        const leavingToday = row('openai', 'gpt-6.1-sol', { missing_runs: RETIRE_AFTER_MISSING_RUNS - 1 })
        const nextDay = planDiscovery([...held, leavingToday], listings(), NOW)
        expect(nextDay.outages).toEqual([])
        expect(nextDay.retirements).toEqual([{ provider: 'openai', from: 'gpt-6.1-sol', to: 'gpt-7-sol' }])
        expect(nextDay.upserts.find(upsert => upsert.model_id === 'gpt-5-a')).toMatchObject({ missing_runs: RETIRE_AFTER_MISSING_RUNS + 1, retired_at: null })

        const twoWeeksOn = planDiscovery(held.map(gone => ({ ...gone, missing_runs: OUTAGE_HOLD_RUNS - 1 })), listings(), NOW)
        expect(twoWeeksOn.outages).toEqual([])
        expect(twoWeeksOn.retirements.map(retirement => retirement.from)).toEqual(['gpt-5-a', 'gpt-5-b', 'gpt-5-c', 'gpt-5-d'])
    })

    it('starts every catalogue on what it lists the first day it answers, and an OpenRouter author on its first models', () => {
        const day1 = planDiscovery([], listings({ openRouter: null }), NOW).upserts as AiModelRow[]
        const day2 = planDiscovery(day1, listings(), NOW).upserts
        const fromOpenRouter = day2.filter(upsert => upsert.source === 'openrouter')
        expect(fromOpenRouter.length).toBeGreaterThan(0)
        expect(fromOpenRouter.every(upsert => upsert.baseline)).toBe(true)

        const onlyOpenAi = [row('openrouter', 'openai/gpt-6-sol', { source: 'openrouter', baseline: true })]
        const { upserts } = planDiscovery(onlyOpenAi, listings({ modelsDev: [] }), NOW)
        expect(upserts.find(upsert => upsert.model_id === 'openai/gpt-7-sol')?.baseline).toBe(false)
        expect(upserts.find(upsert => upsert.model_id === 'anthropic/claude-opus-5.5')?.baseline).toBe(true)
    })

    it('leaves a retired model retired, even back in a catalogue', () => {
        const retired = row('openai', 'gpt-6-sol', { retired_at: '2026-12-10T00:00:00.000Z', successor_id: 'gpt-7-sol' })
        expect(planDiscovery([retired], listings(), NOW).upserts.find(upsert => upsert.model_id === 'gpt-6-sol')).toBeUndefined()
    })
})

describe('successorOf', () => {
    const present: Listing[] = readModelsDev(modelsDev)

    it('takes the successor the team wrote first', () => {
        expect(successorOf('google', 'gemini-4-argon', [])).toBe('gemini-4-carbon')
    })

    it('else the newest of the same line, else of the same stem', () => {
        expect(successorOf('openai', 'gpt-5.6-sol', present)).toBe('gpt-7-sol')
        expect(successorOf('openai', 'gpt-5.6-terra', present)).toBe('gpt-7-sol')
    })

    it('answers nothing for a provider with nothing left to move to', () => {
        expect(successorOf('openai', 'gpt-5.6-sol', [])).toBeNull()
    })
})

describe('labels and the New badge', () => {
    it('names an id no catalogue named', () => {
        expect(labelFromId('gpt-7-nova')).toBe('Gpt 7 Nova')
        expect(labelFromId('some-lab/brand_new-model')).toBe('Brand New Model')
    })

    it('wears the badge for two weeks', () => {
        expect(isNewModel({ first_seen_at: '2026-12-10T00:00:00.000Z' }, NOW.getTime())).toBe(true)
        expect(isNewModel({ first_seen_at: '2026-11-30T00:00:00.000Z' }, NOW.getTime())).toBe(false)
    })
})
