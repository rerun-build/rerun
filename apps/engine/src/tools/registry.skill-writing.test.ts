import { resetRegistryState } from './__fixtures__/registry-mocks.js'
import { ctxWith, namesOf } from './__fixtures__/registry-ctx.js'

const { beforeEach, describe, expect, it } = await import('vitest')
const { buildTools } = await import('./registry.js')
const { TOOL_CALL_TOOL } = await import('./tool-search.js')

beforeEach(resetRegistryState)

// RER-1631: a coworker that only reads its skills keeps every tool that reads one, and nothing that writes.
describe('buildTools with skill writing off', () => {
    it('gives the tools that read its skills and none that write one', async () => {
        const names = await namesOf(ctxWith({ skillWriting: false }))
        expect(names.filter(name => name.startsWith('skill_')).sort()).toEqual(['skill_list', 'skill_read', 'skill_read_file'])
        expect(await namesOf(ctxWith({ skillWriting: false, readOnly: true }))).not.toContain('skill_create')
    })

    it('refuses a skill write, naming where to switch it back on', async () => {
        const { tools, close } = await buildTools(ctxWith({ skillWriting: false }))
        await close()
        const callTool = tools[TOOL_CALL_TOOL] as unknown as { execute: (input: unknown, options: unknown) => Promise<{ error: string }> }
        for (const name of ['skill_create', 'skill_edit', 'skill_delete']) {
            const { error } = await callTool.execute({ tool: name }, { toolCallId: 'c', messages: [] })
            expect(error, name).toContain(`"${name}" belongs to skill writing, a capability a person switched off for you`)
        }
    })
})
