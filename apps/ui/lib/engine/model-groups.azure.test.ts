import { AZURE_QUOTA_REQUEST_URL } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'
import { enabledModels, keyProviders, offeredModels } from './ai-sources'
import { toGroup } from './model-groups'
import type { BoxConnection } from './types'
import { englishTranslator } from '@/lib/i18n/english-translator'

const t = englishTranslator('connections')

function azure(models: string[]): BoxConnection {
    return {
        id: 'cnx-azure',
        name: 'Microsoft Azure',
        provider: 'azure',
        baseUrl: 'https://acme.services.ai.azure.com',
        models,
        extraModels: [],
        azure: {
            deployments: { 'gpt-5.4-mini': { format: 'openai', model: 'gpt-5.4-mini', requestsPerMinute: 200, tokensPerMinute: 200_000 }, 'grok-4.6': { format: 'chat', model: 'grok-4.6' } },
            unavailable: [{ model: 'claude-sonnet-5-5', reason: 'quota' }],
        },
        createdAt: '2026-12-17T00:00:00.000Z',
        connected: true,
        credentialRejected: false,
        planLimits: null,
        cliModels: null,
        providerModels: null,
        discoveredModels: null,
        customHeaders: [],
    }
}

describe('an Azure connection in the pickers', () => {
    it('offers its deployments, a switched off one included, and runs the ones switched on', () => {
        const connection = azure(['gpt-5.4-mini'])
        expect(offeredModels(connection).map(model => model.id)).toEqual(['gpt-5.4-mini', 'grok-4.6'])
        expect(enabledModels(connection).map(model => model.id)).toEqual(['gpt-5.4-mini'])
    })

    it('greys a model the subscription had no quota for, with the link to ask for some', () => {
        const group = toGroup(azure(['gpt-5.4-mini', 'grok-4.6']), t)
        expect(group.models.map(model => model.id)).toEqual(['gpt-5.4-mini', 'grok-4.6', 'claude-sonnet-5-5'])
        expect(group.models.at(-1)).toMatchObject({ label: 'Sonnet 5.5', unavailable: 'No quota on the Azure subscription yet', requestUrl: AZURE_QUOTA_REQUEST_URL })
        expect(group.defaultModel).toBe('gpt-5.4-mini')
    })

    it('sits with the API keys on a machine that runs it, before the custom endpoint', () => {
        expect(keyProviders(true, true).slice(-2)).toEqual(['azure', 'custom'])
        expect(keyProviders(true, false)).not.toContain('azure')
    })
})
