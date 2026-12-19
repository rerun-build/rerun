import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-skill-index-'))
process.env.RERUN_API_KEY = ''

const { describe, expect, it } = await import('vitest')
const { buildSkillIndex } = await import('./index.js')
const { writeSkill } = await import('./loader.js')

describe('buildSkillIndex', () => {
    it('is empty for an agent with no skills', async () => {
        expect(await buildSkillIndex('noskills')).toBe('')
    })

    it('lists every skill and uses the first slug as the /slug example', async () => {
        await writeSkill('indexed', 'Research', 'Looks things up', 'Do research.')
        await writeSkill('indexed', 'Writing', '', 'Write.')

        const index = await buildSkillIndex('indexed')
        expect(index).toContain('for example /research')
        expect(index.endsWith('- Research (slug: research): Looks things up\n- Writing (slug: writing): ')).toBe(true)
        expect(index).not.toContain('Do research.')
    })

    it('keeps the end of a large catalog discoverable without loading procedures', async () => {
        const id = 'large-index'
        for (let i = 0; i < 65; i++) {
            await writeSkill(id, `Playbook ${i}`, 'First line\nSecond line ' + 'very long description '.repeat(50), 'Never inline the body')
        }
        const last = await writeSkill(id, '週次レポート手順', 'A weekly report', 'Never inline the body')
        const index = await buildSkillIndex(id)
        expect(index.length).toBeLessThan(7000)
        expect(index).toContain('First line Second line')
        expect(index).not.toContain('Never inline the body')
        expect(index).toContain('Other skills (names only)')
        expect(index).toContain(`週次レポート手順 (${last.slug})`)
        expect(index).toContain('skill_list')
    })
})
