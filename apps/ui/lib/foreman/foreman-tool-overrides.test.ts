import { describe, expect, it } from 'vitest'

import { ACCOUNT_TOOL_DEFS } from '@/lib/mcp/account-tools'

import { foremanEngineBrief } from './engine-brief'
import { FOREMAN_OVERRIDDEN_TOOL_NAMES, LOOK_TOOL_NAME } from './foreman-tool-overrides'
import { FOREMAN_INBOX_TOOL_DEFS, FOREMAN_ONBOARDING_TOOL_DEFS } from './tool-defs'
import type { ForemanState } from './phase'

const state = { phase: 'companion', answers: {}, foreman: {}, onboardingCompletedAt: null, firstName: 'Ada', language: 'en', entitled: true, trialSpent: false, trialNeedsCard: false, client: 'web', workspaceName: 'Acme', workspacePlan: 'pro', userEmail: 'ada@acme.test', spaces: [], agents: [] } as unknown as ForemanState
const brief = foremanEngineBrief(state, { vault: true, brainSkills: true, serviceTarget: true })
const sent = (name: string) => brief.tools.find(tool => tool.name === name)!
const ORIGINALS = [...ACCOUNT_TOOL_DEFS, ...FOREMAN_INBOX_TOOL_DEFS, ...FOREMAN_ONBOARDING_TOOL_DEFS] as { name: string; description: string; inputSchema: object }[]
const original = (name: string) => ORIGINALS.find(def => def.name === name)!

// The shape a model fills, without the words that explain it.
function withoutDescriptions(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(withoutDescriptions)
    if (!value || typeof value !== 'object') return value
    return Object.fromEntries(Object.entries(value).filter(([key]) => key !== 'description').map(([key, inner]) => [key, withoutDescriptions(inner)]))
}

// The account MCP server and the organizations API keep their descriptions: only the Chief of Staff,
// who reads its charter beside them, gets them short (RER-1061).
describe('the account tools the Chief of Staff is handed', () => {
    it('keep every field, type and enum of the account tools, the look of update_agent apart', () => {
        for (const name of FOREMAN_OVERRIDDEN_TOOL_NAMES) {
            const expected = withoutDescriptions(original(name).inputSchema) as { properties: Record<string, unknown> }
            if (name === 'update_agent') delete expected.properties.look
            expect(withoutDescriptions(sent(name).inputSchema), name).toEqual(expected)
        }
    })

    it('are shorter than the account tools', () => {
        for (const name of FOREMAN_OVERRIDDEN_TOOL_NAMES) expect(JSON.stringify(sent(name)).length, name).toBeLessThan(JSON.stringify(original(name)).length)
    })

    it('leave the account MCP server as it was', () => {
        expect(original('update_agent').description).toContain('Renaming moves the handle too')
        expect((original('update_agent').inputSchema as { properties: Record<string, unknown> }).properties).toHaveProperty('look')
    })

    it('reach the look through a tool of its own, on demand, with the same look schema', () => {
        const look = sent(LOOK_TOOL_NAME).inputSchema as { properties: Record<string, unknown>; required: string[] }
        expect(look.properties.look).toEqual((original('update_agent').inputSchema as { properties: Record<string, unknown> }).properties.look)
        expect(look.required).toEqual(['agentId', 'look'])
        expect(brief.toolsOnDemand?.find(group => group.name === 'coworker_look')?.tools).toEqual([LOOK_TOOL_NAME])
    })

    // The rules of account-tools.test.ts hold here too (RER-253): a capability goes off only on the
    // user's explicit word, and an example of one switched off is tied to what the user said.
    it.each(['create_agent', 'update_agent'])('%s switches a capability off only when the user explicitly asks', name => {
        const tool = sent(name) as unknown as { description: string; inputSchema: { properties: Record<string, { description?: string }> } }
        const texts = [tool.description, tool.inputSchema.properties.tools?.description ?? '', tool.inputSchema.properties.selfImprovement?.description ?? '']
        expect(tool.inputSchema.properties.tools?.description).toMatch(/explicitly asks/)
        expect(tool.inputSchema.properties.selfImprovement?.description).toMatch(/explicitly asks/)
        expect(texts.filter(text => /pass selfImprovement explicitly|pins the coworker/i.test(text))).toEqual([])
        expect(texts.filter(text => /": false/.test(text) && !/the user (said|asked)/i.test(text))).toEqual([])
        expect(tool.description.length).toBeGreaterThanOrEqual(40)
    })
})
