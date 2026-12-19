import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-prompt-skills-'))
process.env.RERUN_API_KEY = ''

const { describe, expect, it } = await import('vitest')
const { agentConfigSchema } = await import('@rerun/contracts')
const { buildSystemPrompt, promptAgent } = await import('../../__fixtures__/prompt-agent.js')
const { writeSkill } = await import('../../../skills/loader.js')
const { createBrainSkill, setBrainSkillAudience } = await import('../../../skills/brain.js')

async function skillsInPrompt(id: string) {
    const config = agentConfigSchema.parse({ name: 'Test', selfImprovement: { enabled: false }, tools: { skills: true, brain: false } })
    const text = await buildSystemPrompt({ ...promptAgent, id, config }, { source: 'chat' })
    return text.match(/<skills>\n([\s\S]*?)\n<\/skills>/)?.[0] ?? ''
}

describe('skill discovery in the coworker prompt', () => {
    it('keeps a small skill index complete without loading procedures', async () => {
        await writeSkill('small', 'Client Report', 'Format weekly\nclient metrics.\n', 'Write report.')
        const block = await skillsInPrompt('small')
        expect(block).toContain('- Client Report (slug: client-report): Format weekly client metrics.')
        expect(block).not.toContain('Other skills (names only)')
        expect(block).not.toContain('Additional skills not listed')
        expect(block).not.toContain('skill_list')
        expect(block).not.toContain('Write report.')
    })

    it('prioritizes local skills, limits large shared catalogs and respects Brain audiences', async () => {
        const id = 'large'
        await writeSkill(id, 'Workflow', 'For the current customer', 'Read the case.')
        for (let i = 0; i < 80; i++) {
            await createBrainSkill({ name: `Company handbook for department ${i}`, description: 'Detailed operating procedure. '.repeat(32), body: 'Shared procedure.', author: 'user:ada@acme.test' })
        }
        const hidden = await createBrainSkill({ name: 'Finance Only Policy', description: 'Only for finance', body: 'Internal.', author: 'user:ada@acme.test' })
        await setBrainSkillAudience(hidden.slug, { boxes: [], coworkers: ['finance-agent'] })

        const block = await skillsInPrompt(id)
        expect(block.length).toBeLessThan(7000)
        expect(block).toContain('- Workflow (slug: workflow): For the current customer')
        expect(block).toContain('Other skills (names only)')
        expect(block).toContain('Additional skills not listed')
        expect(block).toContain('skill_list')
        expect(block).toContain('skill_brain_list')
        expect(block).not.toContain('finance-only-policy')
        expect(block).not.toContain('Shared procedure.')
    })
})
