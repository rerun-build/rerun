import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-my-capabilities-'))
process.env.RERUN_API_KEY = ''

const { describe, expect, it } = await import('vitest')
const { agentConfigSchema } = await import('../../agents/types.js')
const { myCapabilitiesTool } = await import('./my-capabilities.js')
const { runTool } = await import('../__fixtures__/run-tool.js')
type RunContext = import('../../runtime/context.js').RunContext

const readBack = async (config: Record<string, unknown>): Promise<string> => {
    const ctx = { agent: { id: 'a', config: agentConfigSchema.parse({ name: 'a', ...config }) } } as unknown as RunContext
    return String(await runTool(myCapabilitiesTool(ctx).my_capabilities, {}))
}

describe('my_capabilities', () => {
    it('reads skills back as read yes, write no once skill writing is off', async () => {
        const text = await readBack({ skillWriting: false })

        expect(text).toContain('- skills: on (read: yes, write: no)')
        expect(text).toContain('Read only: no')
    })

    it('reads write yes on a default coworker, and each switch a person turned off', async () => {
        const text = await readBack({ tools: { shell: false } })

        expect(text).toContain('- skills: on (read: yes, write: yes)')
        expect(text).toContain('- shell: off')
        expect(text).toContain('- web: on')
    })

    it('reads a read-only coworker as its runs hold it', async () => {
        const text = await readBack({ readOnly: true })

        expect(text).toContain('Read only: yes')
        expect(text).toContain('- filesystem: on (reads only)')
        expect(text).toContain('- shell: off')
        expect(text).toContain('- self-improvement: off')
    })

    it('reads the whole of Skills off when its family is', async () => {
        expect(await readBack({ tools: { skills: false }, skillWriting: false })).toContain('- skills: off')
    })
})
