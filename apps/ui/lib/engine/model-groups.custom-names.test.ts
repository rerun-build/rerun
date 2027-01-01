import { describe, expect, it } from 'vitest'
import { discoveredModelName, modelName, offeredModels } from './ai-sources'
import { pickedModelLabel, toGroup } from './model-groups'
import type { BoxConnection } from './types'
import { englishTranslator } from '@/lib/i18n/english-translator'

const t = englishTranslator('connections')

const UUID = '37f691dd-4788-4041-b199-ed083b8e3636'
const UNNAMED = 'b2e1c0de-0000-4000-8000-000000000000'

function custom(extraModels: string[] = []): BoxConnection {
    return {
        id: 'cnx-custom',
        name: 'NeuroBlock',
        provider: 'custom',
        models: [UUID, UNNAMED],
        extraModels,
        baseUrl: 'https://llm.example.com/v1',
        createdAt: '2026-01-01T00:00:00.000Z',
        connected: true,
        credentialRejected: false,
        planLimits: null,
        cliModels: null,
        providerModels: null,
        discoveredModels: [
            { id: UUID, contextWindow: null, name: 'Operador Rerun 20261216' },
            { id: UNNAMED, contextWindow: null },
            { id: 'typed-extra', contextWindow: null, name: 'Typed by hand' },
        ],
        customHeaders: [],
    }
}

describe("a custom endpoint's models", () => {
    it('go by the name the server lists, by their id when it lists none', () => {
        const labels = offeredModels(custom()).map(model => [model.id, model.label])
        expect(labels).toEqual([
            [UUID, 'Operador Rerun 20261216'],
            [UNNAMED, UNNAMED],
            ['typed-extra', 'Typed by hand'],
        ])
    })

    it('carry that name in every picker group, extra ids included', () => {
        const group = toGroup(custom(['typed-extra']), t)
        expect(group.models.map(model => [model.id, model.label])).toEqual([
            [UUID, 'Operador Rerun 20261216'],
            [UNNAMED, UNNAMED],
            ['typed-extra', 'Typed by hand'],
        ])
        expect(pickedModelLabel([group], 'cnx-custom', UUID)).toBe('Operador Rerun 20261216')
    })

    it('go by the name Rerun knows when the server lists none', () => {
        const connection = { ...custom(), models: ['grok-4.8-experimental'], discoveredModels: [{ id: 'grok-4.8-experimental', contextWindow: null }] }
        expect(offeredModels(connection).map(model => model.label)).toEqual(['Grok 4.8'])
        expect(toGroup(connection, t).models.map(model => model.label)).toEqual(['Grok 4.8'])
        expect(modelName('cnx-custom', 'grok-4.8-experimental', undefined, [connection])).toBe('Grok 4.8')
    })

    it('go by the name Rerun knows when added by hand, by their id when it knows none', () => {
        const group = toGroup(custom(['grok-4.8-experimental', 'house-model-x']), t)
        expect(group.models.slice(-2).map(model => [model.id, model.label])).toEqual([
            ['grok-4.8-experimental', 'Grok 4.8'],
            ['house-model-x', 'house-model-x'],
        ])
        expect(pickedModelLabel([group], 'cnx-custom', 'grok-4.8-experimental')).toBe('Grok 4.8')
    })

    it('are named wherever a pair is named, once the connections are known', () => {
        const connections = [custom()]
        expect(modelName('cnx-custom', UUID, undefined, connections)).toBe('Operador Rerun 20261216')
        expect(modelName('cnx-custom', UNNAMED, undefined, connections)).toBe(UNNAMED)
        expect(modelName('cnx-custom', UUID)).toBe(UUID)
        expect(modelName('cnx-other', UUID, undefined, connections)).toBe(UUID)
    })

    it('are found by id alone where no connection is recorded', () => {
        expect(discoveredModelName([custom()], null, UUID)).toBe('Operador Rerun 20261216')
        expect(discoveredModelName([custom()], null, UNNAMED)).toBeUndefined()
    })

    it('leave a model the catalog names as it is where no connection is recorded', () => {
        const router = { ...custom(), discoveredModels: [{ id: 'claude-sonnet-5-5', contextWindow: null, name: 'Anthropic: Claude Sonnet 5.5' }] }
        expect(discoveredModelName([router], null, 'claude-sonnet-5-5')).toBeUndefined()
        expect(modelName('', 'claude-sonnet-5-5', undefined, [router])).toBe('Sonnet 5.5')
        expect(modelName('cnx-custom', 'claude-sonnet-5-5', undefined, [router])).toBe('Anthropic: Claude Sonnet 5.5')
    })
})
