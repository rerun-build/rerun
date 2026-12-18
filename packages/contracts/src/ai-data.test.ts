import { describe, expect, it } from 'vitest'

import { aiHelperRuns, DEFAULT_AI_DATA, effectiveAiData, isNotInRegionError, openRouterApiBase, openRouterRegionProblem, ownAiData, readAiData, readOrganizationAiData } from './ai-data.js'

describe('the AI data of a workspace', () => {
    it('is its own choice, else its organization’s, else global with everything on', () => {
        const own = { region: 'us', helpers: { routing: false } }
        const organization = { region: 'eu', helpers: {}, workspacesMayChange: true }
        expect(effectiveAiData(own, organization).region).toBe('us')
        expect(effectiveAiData(null, organization).region).toBe('eu')
        expect(effectiveAiData(null, null)).toEqual(DEFAULT_AI_DATA)
    })

    it('follows its organization while the organization keeps its admins from changing it', () => {
        const locked = { region: 'eu', helpers: {}, workspacesMayChange: false }
        const open = { ...locked, workspacesMayChange: true }
        const byItsAdmins = { region: 'global', helpers: {}, setBy: 'workspace' }
        const byTheOrganization = { region: 'us', helpers: {}, setBy: 'organization' }
        expect(effectiveAiData(byItsAdmins, locked).region).toBe('eu')
        expect(ownAiData(byItsAdmins, locked)).toBeNull()
        expect(effectiveAiData(byItsAdmins, open).region).toBe('global')
        expect(effectiveAiData(byTheOrganization, locked).region).toBe('us')
    })

    it('keeps on a feature a stored value does not name, and refuses an unknown region', () => {
        expect(readAiData({ region: 'us', helpers: { routing: false } })?.helpers).toEqual({ screen: true, routing: false, checkins: true, industry: true, ideas: true })
        expect(readAiData({ region: 'mars' })).toBeNull()
        expect(readAiData('eu')).toBeNull()
    })

    it('lets workspaces change it unless the organization said otherwise', () => {
        expect(readOrganizationAiData(null).workspacesMayChange).toBe(true)
        expect(readOrganizationAiData({ region: 'eu', helpers: {}, workspacesMayChange: false }).workspacesMayChange).toBe(false)
    })

    it('runs no feature on the Europe route, whatever is stored', () => {
        const helpers = DEFAULT_AI_DATA.helpers
        expect(aiHelperRuns({ region: 'eu', helpers }, 'screen')).toBe(false)
        expect(aiHelperRuns({ region: 'us', helpers }, 'screen')).toBe(true)
        expect(aiHelperRuns({ region: 'global', helpers: { ...helpers, routing: false } }, 'routing')).toBe(false)
    })
})

describe('the OpenRouter route', () => {
    it('is an address of its own per region', () => {
        expect(openRouterApiBase('global')).toBe('https://openrouter.ai/api/v1')
        expect(openRouterApiBase('eu')).toBe('https://eu.openrouter.ai/api/v1')
        expect(openRouterApiBase('us')).toBe('https://us.openrouter.ai/api/v1')
    })

    it('reads the answer of a model no provider of the region serves', () => {
        expect(isNotInRegionError('{"error":{"message":"No endpoints found supporting your data region.","code":404}}')).toBe(true)
        expect(isNotInRegionError('{"error":{"message":"Rate limited"}}')).toBe(false)
    })

    it('refuses a key the regional address turns away, and lets an outage through', async () => {
        const answer = (status: number) => (async () => new Response('{}', { status })) as unknown as typeof fetch
        expect(await openRouterRegionProblem('eu', 'sk-or', answer(403))).toEqual({ host: 'eu.openrouter.ai' })
        expect(await openRouterRegionProblem('eu', 'sk-or', answer(200))).toBeNull()
        expect(await openRouterRegionProblem('eu', 'sk-or', answer(503))).toBeNull()
        expect(await openRouterRegionProblem('global', 'sk-or', answer(403))).toBeNull()
        const down = (async () => {
            throw new Error('offline')
        }) as unknown as typeof fetch
        expect(await openRouterRegionProblem('us', 'sk-or', down)).toBeNull()
    })
})
