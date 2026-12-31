import { describe, expect, it } from 'vitest'

import { ACCOUNT_TOOL_DEFS } from '@/lib/mcp/account-tools'

import { foremanEngineBrief } from './engine-brief'
import { CAPABILITIES_TOOL_NAME, FOREMAN_OVERRIDDEN_TOOL_NAMES, LOOK_TOOL_NAME } from './foreman-tool-overrides'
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
const FIELDS_APART: Record<string, string[]> = { create_agent: ['tools', 'selfImprovement'], update_agent: ['look', 'tools', 'selfImprovement'], send_message: ['data'] }
// Only the Chief of Staff sends them, for the hub to check (RER-1765).
const FIELDS_ADDED: Record<string, string[]> = { update_brain_skill: ['userApproved'] }
// Longer than the server's: each carries a rule its charter used to say (RER-678 for cancel_run).
const RULE_CARRIERS = ['cancel_run', 'get_team_status', 'list_ai_connections', 'upsert_trigger', 'update_brain_skill']
const updateAgentField = (field: string) => (original('update_agent').inputSchema as { properties: Record<string, unknown> }).properties[field]

describe('the account tools the Chief of Staff is handed', () => {
    it('keep every field, type and enum of the account tools, but the look and the capabilities of a coworker', () => {
        for (const name of FOREMAN_OVERRIDDEN_TOOL_NAMES) {
            const expected = withoutDescriptions(original(name).inputSchema) as { properties: Record<string, unknown> }
            for (const field of FIELDS_APART[name] ?? []) delete expected.properties[field]
            const actual = withoutDescriptions(sent(name).inputSchema) as { properties: Record<string, unknown> }
            for (const field of FIELDS_ADDED[name] ?? []) delete actual.properties[field]
            expect(actual, name).toEqual(expected)
        }
    })

    it('ask the hub for the user\'s yes before changing a skill of the Brain', () => {
        const update = sent('update_brain_skill') as unknown as { description: string; inputSchema: { properties: Record<string, { type?: string }>; required: string[] } }
        expect(update.inputSchema.properties.userApproved?.type).toBe('boolean')
        expect(update.inputSchema.required).toEqual(['slug'])
        expect(update.description).toContain('userApproved: true')
        expect((original('update_brain_skill').inputSchema as { properties: Record<string, unknown> }).properties).not.toHaveProperty('userApproved')
    })

    it('are shorter than the account tools, but the ones that carry a rule of the charter', () => {
        for (const name of FOREMAN_OVERRIDDEN_TOOL_NAMES.filter(name => !RULE_CARRIERS.includes(name))) expect(JSON.stringify(sent(name)).length, name).toBeLessThan(JSON.stringify(original(name)).length)
    })

    it('leave the account MCP server as it was', () => {
        expect(original('update_agent').description).toContain('Renaming moves the handle too')
        for (const field of ['look', 'tools', 'selfImprovement']) expect((original('update_agent').inputSchema as { properties: Record<string, unknown> }).properties).toHaveProperty(field)
        expect((original('create_agent').inputSchema as { properties: Record<string, unknown> }).properties).toHaveProperty('tools')
        expect((original('send_message').inputSchema as { properties: Record<string, unknown> }).properties).toHaveProperty('data')
    })

    it('reach the look through a tool of its own, on demand, with the same look schema', () => {
        const look = sent(LOOK_TOOL_NAME).inputSchema as { properties: Record<string, unknown>; required: string[] }
        expect(look.properties.look).toEqual(updateAgentField('look'))
        expect(look.required).toEqual(['agentId', 'look'])
        expect(brief.toolsOnDemand?.find(group => group.name === 'coworker_look')?.tools).toEqual([LOOK_TOOL_NAME])
    })

    it('reach the capabilities through a tool of their own, on demand, with the same schemas', () => {
        const capabilities = sent(CAPABILITIES_TOOL_NAME).inputSchema as { properties: Record<string, unknown>; required: string[] }
        expect(capabilities.properties.tools).toEqual(updateAgentField('tools'))
        expect(capabilities.properties.selfImprovement).toEqual(updateAgentField('selfImprovement'))
        expect(capabilities.required).toEqual(['agentId'])
        expect(brief.toolsOnDemand?.find(group => group.name === 'coworker_capabilities')?.tools).toEqual([CAPABILITIES_TOOL_NAME])
    })

    // The rules of account-tools.test.ts hold here too (RER-253): a capability goes off only on the
    // user's explicit word, and an example of one switched off is tied to what the user said.
    it('switches a capability off only when the user explicitly asks', () => {
        const tool = sent(CAPABILITIES_TOOL_NAME) as unknown as { description: string; inputSchema: { properties: Record<string, { description?: string }> } }
        const texts = [tool.description, tool.inputSchema.properties.tools?.description ?? '', tool.inputSchema.properties.selfImprovement?.description ?? '']
        expect(tool.description).toMatch(/explicitly asks/)
        expect(tool.inputSchema.properties.tools?.description).toMatch(/explicitly asks/)
        expect(tool.inputSchema.properties.selfImprovement?.description).toMatch(/explicitly asks/)
        expect(texts.filter(text => /pass selfImprovement explicitly|pins the coworker/i.test(text))).toEqual([])
        expect(texts.filter(text => /": false/.test(text) && !/the user (said|asked)/i.test(text))).toEqual([])
        expect(sent('create_agent').description).toMatch(/explicitly asks/)
        expect((sent('create_agent').inputSchema as { properties: Record<string, unknown> }).properties).not.toHaveProperty('tools')
    })
})
