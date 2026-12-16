import { describe, expect, it } from 'vitest'
import { agyModelsOf, forgetAgyAccount, readAccountTier, recordAgySession } from './agy-account.js'
import { forgetCliModels, readCliModels } from './cli-models.js'

// The model option of `session/new` on Google AI Pro (1.5.32, 16/12/2026).
const PRO_SESSION = {
    sessionId: 's',
    configOptions: [
        {
            id: 'model',
            category: 'model',
            currentValue: 'gemini-4-neon',
            options: ['gemini-4-neon', 'gemini-4-carbon', 'gemini-4-hydrogen', 'gemini-pro-orchestrator-neon', 'gemini-pro-orchestrator', 'gemini-pro-orchestrator-argon', 'claude-opus-5-5', 'claude-sonnet-5-5'].map(value => ({ value })),
        },
    ],
    _meta: { antigravity: { tier: { name: 'Google AI Pro', id: 'g1-pro-tier', upgradeUri: 'https://antigravity.google/g1-upgrade' } } },
}

describe('what a session says of the account', () => {
    it('lists the models the account is served, without the Orchestrator ones', () => {
        expect(agyModelsOf(PRO_SESSION)).toEqual(['agy/gemini-4-neon', 'agy/gemini-4-carbon', 'agy/gemini-4-hydrogen', 'agy/claude-opus-5-5', 'agy/claude-sonnet-5-5'])
        expect(agyModelsOf({ sessionId: 's' })).toEqual([])
    })

    it('keeps the tier and the models for the connection, until it is forgotten', () => {
        recordAgySession('cnx-tier', PRO_SESSION)
        expect(readAccountTier('cnx-tier')).toEqual({ id: 'g1-pro-tier', name: 'Google AI Pro' })
        expect(readCliModels('cnx-tier')?.models).toContain('agy/claude-opus-5-5')
        forgetAgyAccount('cnx-tier')
        forgetCliModels('cnx-tier')
        expect(readAccountTier('cnx-tier')).toBeNull()
    })

    it('keeps no tier a session did not name', () => {
        recordAgySession('cnx-no-tier', { sessionId: 's' })
        expect(readAccountTier('cnx-no-tier')).toBeNull()
    })
})
