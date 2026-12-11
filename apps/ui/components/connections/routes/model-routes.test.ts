import { describe, expect, it } from 'vitest'
import type { BoxConnection } from '@/lib/engine/types'
import { weightedPick } from './model-routes'

function connection(id: string, provider: BoxConnection['provider'], models: string[], extraModels: string[] = []): BoxConnection {
    return { id, name: id, provider, models, extraModels, createdAt: '2026-01-01T00:00:00.000Z', connected: true, credentialRejected: false, planLimits: null, cliModels: null, providerModels: null, discoveredModels: null, customHeaders: [] }
}

describe('the model a ready-made route moves to', () => {
    const claude = connection('claude', 'claude', ['claude-haiku-5-5', 'claude-sonnet-5-5', 'claude-opus-5-5'])

    it('is the lightest or the strongest model the default connection rates, around the default', () => {
        const current = { connectionId: 'claude', model: 'claude-sonnet-5-5' }
        expect(weightedPick([claude], current, 'light')).toEqual({ connectionId: 'claude', model: 'claude-haiku-5-5' })
        expect(weightedPick([claude], current, 'strong')).toEqual({ connectionId: 'claude', model: 'claude-opus-5-5' })
    })

    it('offers nothing of a weight the default model already is', () => {
        expect(weightedPick([claude], { connectionId: 'claude', model: 'claude-haiku-5-5' }, 'light')).toBeNull()
        expect(weightedPick([claude], { connectionId: 'claude', model: 'claude-opus-5-5' }, 'strong')).toBeNull()
    })

    it('leaves out a model the catalogue does not rate', () => {
        const withUnrated = connection('claude', 'claude', ['claude-sonnet-5-5', 'claude-opus-5-5'], ['some-unrated-model'])
        expect(weightedPick([withUnrated], { connectionId: 'claude', model: 'claude-opus-5-5' }, 'light')).toEqual({ connectionId: 'claude', model: 'claude-sonnet-5-5' })
    })

    it('offers nothing on a default model the catalogue does not rate', () => {
        const custom = connection('ollama', 'custom', ['llama-4-70b', 'qwen-3'])
        expect(weightedPick([custom], { connectionId: 'ollama', model: 'llama-4-70b' }, 'light')).toBeNull()
        expect(weightedPick([custom], { connectionId: 'ollama', model: 'llama-4-70b' }, 'strong')).toBeNull()
    })
})
