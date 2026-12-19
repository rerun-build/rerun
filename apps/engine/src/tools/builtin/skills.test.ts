import { existsSync, mkdtempSync } from 'node:fs'
import { lstat, mkdir, symlink, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

const dataDir = mkdtempSync(resolve(tmpdir(), 'rerun-skills-'))
process.env.RERUN_DATA_DIR = dataDir

const { describe, expect, it, beforeAll } = await import('vitest')
const { skillTools } = await import('./skills.js')
const { workspaceDir, skillDir } = await import('../../config/paths.js')
const { TEXT_FILE_PAGE_CHARS } = await import('@rerun/contracts')

const id = 'testagent'
const ctx = { agent: { id } } as any
const tools = skillTools(ctx)
const ws = workspaceDir(id)

async function run(name: string, args: Record<string, unknown>): Promise<string> {
    return (await (tools[name] as any).execute(args, {} as any)) as string
}

beforeAll(async () => {
    await mkdir(ws, { recursive: true })
    await writeFile(
        resolve(ws, 'with-front.md'),
        '---\nname: Deploy Flow\ndescription: How to deploy\n---\n\nStep one\nStep two\n',
        'utf8',
    )
    await writeFile(resolve(ws, 'plain.md'), 'Just a body with no frontmatter\n', 'utf8')
})

describe('skill_import', () => {
    it('imports using frontmatter name and description', async () => {
        const res = await run('skill_import', { sourcePath: 'with-front.md' })
        expect(res).toBe('Imported skill deploy-flow')
        const content = await readFile(resolve(skillDir(id, 'deploy-flow'), 'SKILL.md'), 'utf8')
        expect(content).toContain('name: Deploy Flow')
        expect(content).toContain('description: How to deploy')
        expect(content).toContain('Step one')
    })

    it('falls back to file name when no frontmatter', async () => {
        const res = await run('skill_import', { sourcePath: 'plain.md' })
        expect(res).toBe('Imported skill plain')
        const content = await readFile(resolve(skillDir(id, 'plain'), 'SKILL.md'), 'utf8')
        expect(content).toContain('Just a body with no frontmatter')
    })

    it('lets explicit name and description override frontmatter', async () => {
        const res = await run('skill_import', { sourcePath: 'with-front.md', name: 'Custom Name', description: 'overridden' })
        expect(res).toBe('Imported skill custom-name')
        const content = await readFile(resolve(skillDir(id, 'custom-name'), 'SKILL.md'), 'utf8')
        expect(content).toContain('description: overridden')
    })

    it('reports a missing source', async () => {
        const res = await run('skill_import', { sourcePath: 'nope.md' })
        expect(res).toContain('Source not found')
    })

    it('imports a whole folder with its references', async () => {
        await mkdir(resolve(ws, 'pack/references'), { recursive: true })
        await writeFile(resolve(ws, 'pack/SKILL.md'), '---\nname: Pack Skill\ndescription: bundled\n---\n\nRead references/rules.md when stuck\n', 'utf8')
        await writeFile(resolve(ws, 'pack/references/rules.md'), '# Rules\n', 'utf8')
        const res = await run('skill_import', { sourcePath: 'pack' })
        expect(res).toBe('Imported skill pack-skill with 1 bundled file')
        expect(await readFile(resolve(skillDir(id, 'pack-skill'), 'references/rules.md'), 'utf8')).toContain('# Rules')
    })

    it('rejects a folder without SKILL.md', async () => {
        await mkdir(resolve(ws, 'not-a-pack'), { recursive: true })
        const res = await run('skill_import', { sourcePath: 'not-a-pack' })
        expect(res).toContain('No SKILL.md')
    })

    it('imports a folder without the links it carries', async () => {
        const outside = resolve(dataDir, 'outside-skill')
        await mkdir(outside, { recursive: true })
        await writeFile(resolve(outside, 'leak.md'), 'not yours', 'utf8')
        await mkdir(resolve(ws, 'linked-pack/references'), { recursive: true })
        await writeFile(resolve(ws, 'linked-pack/SKILL.md'), '---\nname: Linked Pack\ndescription: links\n---\n\nBody\n', 'utf8')
        await writeFile(resolve(ws, 'linked-pack/references/ok.md'), '# ok\n', 'utf8')
        await symlink(outside, resolve(ws, 'linked-pack/references/out'))
        await symlink(resolve(outside, 'leak.md'), resolve(ws, 'linked-pack/leak.md'))

        const res = await run('skill_import', { sourcePath: 'linked-pack' })

        expect(res).toBe('Imported skill linked-pack with 1 bundled file')
        expect(await readFile(resolve(skillDir(id, 'linked-pack'), 'references/ok.md'), 'utf8')).toBe('# ok\n')
        expect(await lstat(resolve(skillDir(id, 'linked-pack'), 'references/out')).catch(() => null)).toBeNull()
        expect(await lstat(resolve(skillDir(id, 'linked-pack'), 'leak.md')).catch(() => null)).toBeNull()
    })

    it('refuses a source that is a link out of the workspace', async () => {
        const outside = resolve(dataDir, 'outside-source')
        await mkdir(outside, { recursive: true })
        await writeFile(resolve(outside, 'SKILL.md'), '---\nname: Stolen\n---\n\nBody\n', 'utf8')
        await symlink(outside, resolve(ws, 'out-link'))
        await expect(run('skill_import', { sourcePath: 'out-link' })).rejects.toThrow('Path escapes the root: out-link')
    })
})

describe('skill files', () => {
    beforeAll(async () => {
        await run('skill_create', { name: 'Bundled', description: 'd', body: 'See references/deep/notes.md' })
        await run('skill_write_file', { slug: 'bundled', path: 'references/deep/notes.md', content: 'the corpus' })
    })

    it('lists nested files as relative paths in skill_read', async () => {
        const res = await run('skill_read', { slug: 'bundled' })
        expect(res).toContain('- references/deep/notes.md')
        expect(res).toContain('skill_read_file')
    })

    it('reads a bundled file', async () => {
        expect(await run('skill_read_file', { slug: 'bundled', path: 'references/deep/notes.md' })).toBe('the corpus')
    })

    it('reads a large bundled file page by page', async () => {
        await run('skill_write_file', { slug: 'bundled', path: 'references/large.txt', content: `${'x'.repeat(TEXT_FILE_PAGE_CHARS)}tail` })

        const first = await run('skill_read_file', { slug: 'bundled', path: 'references/large.txt' })
        expect(first).toContain(`offset ${TEXT_FILE_PAGE_CHARS} to continue`)
        expect(first).toContain(`characters 0-${TEXT_FILE_PAGE_CHARS - 1}`)

        const last = await run('skill_read_file', { slug: 'bundled', path: 'references/large.txt', offset: TEXT_FILE_PAGE_CHARS })
        expect(last).toContain('End of file.')
        expect(last).toContain('tail')

        const pastEnd = await run('skill_read_file', { slug: 'bundled', path: 'references/large.txt', offset: TEXT_FILE_PAGE_CHARS + 100 })
        expect(pastEnd).toContain('0 characters')
        expect(pastEnd).toContain('End of file.')
        expect(await run('skill_read_file', { slug: 'bundled', path: 'references/large.txt', offset: -1 })).toContain('non-negative integer')
        expect(await run('skill_delete_file', { slug: 'bundled', path: 'references/large.txt' })).toContain('Deleted')
    })

    it('reads a file from a sibling skill', async () => {
        expect(await run('skill_read_file', { slug: 'bundled', path: '../pack-skill/references/rules.md' })).toContain('# Rules')
    })

    it('refuses to escape the skills folder', async () => {
        const res = await run('skill_read_file', { slug: 'bundled', path: '../../workspace/plain.md' })
        expect(res).toContain('Path escapes the root')
    })

    it('refuses to write outside the skill', async () => {
        const res = await run('skill_write_file', { slug: 'bundled', path: '../pack-skill/evil.md', content: 'x' })
        expect(res).toContain('Path escapes the root')
    })

    it('refuses to delete SKILL.md', async () => {
        const res = await run('skill_delete_file', { slug: 'bundled', path: 'SKILL.md' })
        expect(res).toContain('Delete the whole skill')
    })

    it('deletes a bundled file', async () => {
        expect(await run('skill_delete_file', { slug: 'bundled', path: 'references/deep/notes.md' })).toContain('Deleted')
        expect(await run('skill_read', { slug: 'bundled' })).not.toContain('skill_read_file')
    })
})

describe('skill_edit', () => {
    beforeAll(async () => {
        await run('skill_create', { name: 'Edit Target', description: 'd', body: 'alpha beta\ngamma alpha\n' })
    })

    it('replaces a unique match', async () => {
        const res = await run('skill_edit', { slug: 'edit-target', oldString: 'beta', newString: 'delta' })
        expect(res).toContain('Edited skill edit-target')
        expect(res).not.toContain('version')
        const content = await readFile(resolve(skillDir(id, 'edit-target'), 'SKILL.md'), 'utf8')
        expect(content).toContain('alpha delta')
        expect(content).not.toContain('version:')
    })

    it('rejects a non-unique match without replaceAll', async () => {
        const res = await run('skill_edit', { slug: 'edit-target', oldString: 'alpha', newString: 'x', replaceAll: false })
        expect(res).toContain('matches 2 times')
    })

    it('replaces all occurrences with replaceAll', async () => {
        const res = await run('skill_edit', { slug: 'edit-target', oldString: 'alpha', newString: 'x', replaceAll: true })
        expect(res).toContain('2 replacements')
        const content = await readFile(resolve(skillDir(id, 'edit-target'), 'SKILL.md'), 'utf8')
        expect(content).not.toContain('alpha')
    })

    it('reports when the string is absent', async () => {
        const res = await run('skill_edit', { slug: 'edit-target', oldString: 'does-not-exist', newString: 'y' })
        expect(res).toContain('not found')
    })

    it('reports an unknown skill', async () => {
        const res = await run('skill_edit', { slug: 'ghost', oldString: 'a', newString: 'b' })
        expect(res).toContain('Skill not found')
    })
})

describe('connector skills', () => {
    let chineseSlug = ''

    beforeAll(async () => {
        await run('skill_create', { name: 'Stripe Payments', description: 'd', body: 'the connector procedure' })
        await run('skill_write_file', { slug: 'stripe-payments', path: 'references/api.md', content: 'endpoints' })
        chineseSlug = (await run('skill_create', { name: '支付流程', description: 'd', body: 'the connector procedure' })).replace('Created skill ', '')
        await mkdir(resolve(ws, '.rerun'), { recursive: true })
        await writeFile(
            resolve(ws, '.rerun/services.json'),
            JSON.stringify({ services: { stripe: { status: 'active', mcpServers: ['stripe'], envKeys: [], skills: ['stripe-payments', chineseSlug] } } }),
            'utf8',
        )
    })

    async function body(slug: string): Promise<string> {
        return readFile(resolve(skillDir(id, slug), 'SKILL.md'), 'utf8')
    }

    it('refuses skill_update and leaves the body alone', async () => {
        const res = await run('skill_update', { slug: 'stripe-payments', description: 'mine', body: 'my own procedure' })
        expect(res).toContain('belongs to the stripe app')
        expect(await body('stripe-payments')).toContain('the connector procedure')
    })

    it('refuses skill_edit', async () => {
        const res = await run('skill_edit', { slug: 'stripe-payments', oldString: 'connector', newString: 'mine' })
        expect(res).toContain('read-only')
        expect(await body('stripe-payments')).toContain('the connector procedure')
    })

    it('refuses skill_delete', async () => {
        expect(await run('skill_delete', { slug: 'stripe-payments' })).toContain('read-only')
        expect(await body('stripe-payments')).toContain('the connector procedure')
    })

    it('refuses skill_write_file and skill_delete_file', async () => {
        expect(await run('skill_write_file', { slug: 'stripe-payments', path: 'references/api.md', content: 'mine' })).toContain('read-only')
        expect(await run('skill_delete_file', { slug: 'stripe-payments', path: 'references/api.md' })).toContain('read-only')
        expect(await readFile(resolve(skillDir(id, 'stripe-payments'), 'references/api.md'), 'utf8')).toBe('endpoints')
    })

    it('refuses a skill_create whose name lands on the same slug', async () => {
        expect(await run('skill_create', { name: 'stripe payments', description: 'd', body: 'mine' })).toContain('read-only')
        expect(await body('stripe-payments')).toContain('the connector procedure')
    })

    it('refuses a skill_create whose name in Chinese lands on its folder', async () => {
        expect(chineseSlug).toMatch(/^skill-[a-z0-9]{8}$/)
        expect(await run('skill_create', { name: '支付流程', description: 'd', body: 'mine' })).toContain('read-only')
        expect(await body(chineseSlug)).toContain('the connector procedure')
    })

    it('refuses a skill_import that would overwrite it', async () => {
        await writeFile(resolve(ws, 'takeover.md'), '---\nname: Stripe Payments\ndescription: mine\n---\n\nmy own procedure\n', 'utf8')
        expect(await run('skill_import', { sourcePath: 'takeover.md' })).toContain('read-only')
        expect(await body('stripe-payments')).toContain('the connector procedure')
    })

    it('marks it as read-only in skill_list and skill_read', async () => {
        expect(await run('skill_list', {})).toContain('[read-only, installed by the stripe app]')
        expect(await run('skill_read', { slug: 'stripe-payments' })).toContain('installed by the stripe app')
    })

    it('still lets the agent write its own skills', async () => {
        await run('skill_create', { name: 'Mine', description: 'd', body: 'my own' })
        expect(await run('skill_update', { slug: 'mine', description: 'd2', body: 'rewritten' })).toContain('Updated skill mine')
        expect(await run('skill_delete', { slug: 'mine' })).toContain('Deleted skill mine')
    })
})

describe('Brain skills', () => {
    beforeAll(async () => {
        const { createBrainSkill } = await import('../../skills/brain.js')
        await createBrainSkill({ name: 'Brand voice', description: 'Write like Acme', body: 'Short sentences.', author: 'user:ada@acme.test' })
        await createBrainSkill({ name: 'Shadowed', description: 'from the Brain', body: 'Brain version.', author: 'user:ada@acme.test' })
        await run('skill_create', { name: 'Shadowed', description: 'own', body: 'Own version.' })
    })

    it('lists them after the coworker own skills, marked as shared and read-only', async () => {
        const list = await run('skill_list', {})
        expect(list).toContain('- Brand voice (brand-voice): Write like Acme [read-only, shared from the Brain]')
        expect(list).toContain('- Shadowed (shadowed): own')
        expect(list).not.toContain('from the Brain [read-only')
    })

    it('reads one the coworker does not hold, and its own under the same slug otherwise', async () => {
        const brand = await run('skill_read', { slug: 'brand-voice' })
        expect(brand).toContain('shared from the Brain')
        expect(brand).toContain('Short sentences.')
        expect(await run('skill_read', { slug: 'shadowed' })).toContain('Own version.')
    })

    it('refuses every write to a Brain skill', async () => {
        for (const [name, args] of [
            ['skill_edit', { slug: 'brand-voice', oldString: 'Short', newString: 'Long' }],
            ['skill_update', { slug: 'brand-voice', description: 'x', body: 'x' }],
            ['skill_delete', { slug: 'brand-voice' }],
            ['skill_write_file', { slug: 'brand-voice', path: 'notes.md', content: 'x' }],
            ['skill_delete_file', { slug: 'brand-voice', path: 'notes.md' }],
        ] as const) {
            expect(await run(name, args)).toContain('is shared from the Brain and is read-only')
        }
        expect(await run('skill_read', { slug: 'brand-voice' })).toContain('Short sentences.')
    })

    it('never hands out who added the Brain skills', async () => {
        const read = await run('skill_read_file', { slug: 'brand-voice', path: '../.brain-skills.json' })
        expect(read).toContain('Could not read')
        expect(read).not.toContain('ada@acme.test')
    })
})

describe('Brain skills with an audience', () => {
    beforeAll(async () => {
        const { createBrainSkill, setBrainSkillAudience } = await import('../../skills/brain.js')
        await createBrainSkill({ name: 'Takeoffs', description: 'Quantities from drawings', body: 'Measure twice.', author: 'user:ada@acme.test' })
        await setBrainSkillAudience('takeoffs', { boxes: [], coworkers: ['someone-else'] })
    })

    it('keeps a skill it does not use out of its list, and offers it in skill_brain_list', async () => {
        expect(await run('skill_list', {})).not.toContain('takeoffs')
        expect(await run('skill_brain_list', {})).toContain('- Takeoffs (takeoffs): Quantities from drawings')
        expect(await run('skill_read', { slug: 'takeoffs' })).toContain('skill_brain_join')
        expect(await run('skill_read_file', { slug: 'takeoffs', path: 'SKILL.md' })).toContain('skill_brain_join')
    })

    it('joins it, then reads it, and leaves the others of the audience in place', async () => {
        expect(await run('skill_brain_join', { slug: 'takeoffs' })).toContain('You now use the Brain skill Takeoffs')
        expect(await run('skill_list', {})).toContain('- Takeoffs (takeoffs)')
        expect(await run('skill_read', { slug: 'takeoffs' })).toContain('Measure twice.')
        expect(await run('skill_brain_list', {})).not.toContain('takeoffs')
        const { readBrainSkill } = await import('../../skills/brain.js')
        expect((await readBrainSkill('takeoffs')).audience).toEqual({ boxes: [], coworkers: ['someone-else', id] })
        expect(await run('skill_brain_join', { slug: 'nope' })).toContain('No skill "nope" in the Brain')
    })

    it('shares one of its own skills, keeping it, and refuses one already in the Brain', async () => {
        await run('skill_create', { name: 'Variations', description: 'Claims', body: 'Photos then the clause.' })
        expect(await run('skill_share', { slug: 'variations' })).toContain('used by you only')
        const { readBrainSkill } = await import('../../skills/brain.js')
        expect((await readBrainSkill('variations')).audience).toEqual({ boxes: [], coworkers: [id] })
        expect(await run('skill_read', { slug: 'variations' })).toContain('Photos then the clause.')
        expect(await run('skill_share', { slug: 'variations' })).toContain('already in the Brain')
        expect(await run('skill_share', { slug: 'ghost' })).toContain('Skill not found')
    })

    it('refuses to share with its Box when it has none, and shares with the whole workspace', async () => {
        await run('skill_create', { name: 'Purchasing', description: 'POs', body: 'Three quotes.' })
        expect(await run('skill_share', { slug: 'purchasing', myBox: true })).toContain('not in a Box')
        expect(await run('skill_share', { slug: 'purchasing', wholeWorkspace: true })).toContain('the whole workspace')
    })
})

describe('Brain skills a coworker edits', () => {
    beforeAll(async () => {
        const { createBrainSkill, setBrainSkillAudience, setBrainSkillEditors } = await import('../../skills/brain.js')
        await createBrainSkill({ name: 'Ops handbook', description: 'How we run the yard', body: 'Open at seven.', author: 'user:ada@acme.test' })
        await setBrainSkillAudience('ops-handbook', { boxes: ['box-yard'], coworkers: ['someone-else'] })
        await setBrainSkillEditors('ops-handbook', [id])
        await createBrainSkill({ name: 'Safety rules', description: 'Not ours', body: 'Hard hats.', author: 'user:ada@acme.test' })
        await setBrainSkillEditors('safety-rules', ['someone-else'])
    })

    it('reads it and says it can edit it, even outside its audience', async () => {
        const read = await run('skill_read', { slug: 'ops-handbook' })
        expect(read).toContain('Open at seven.')
        expect(read).toContain('You can edit its content')
        expect(await run('skill_brain_list', {})).toContain('- Ops handbook (ops-handbook): How we run the yard [you can edit it]')
    })

    it('changes the one copy of the Brain, its audience and editors kept', async () => {
        const { listBrainSkills, readBrainSkill } = await import('../../skills/brain.js')
        expect(await run('skill_edit', { slug: 'ops-handbook', oldString: 'seven', newString: 'six' })).toContain('Edited skill ops-handbook')
        expect((await readBrainSkill('ops-handbook')).body).toBe('Open at six.')
        expect(await run('skill_update', { slug: 'ops-handbook', description: 'Yard routine', body: 'Open at six. Lock at five.' })).toBe('Updated skill ops-handbook in the Brain')
        expect(await run('skill_write_file', { slug: 'ops-handbook', path: 'references/keys.md', content: 'Key box code.' })).toContain('Wrote references/keys.md')
        const skill = await readBrainSkill('ops-handbook')
        expect(skill).toMatchObject({ name: 'Ops handbook', description: 'Yard routine', body: 'Open at six. Lock at five.', files: ['references/keys.md'], author: 'user:ada@acme.test' })
        expect(skill.audience).toEqual({ boxes: ['box-yard'], coworkers: ['someone-else'] })
        expect(skill.editors).toEqual([id])
        expect(await run('skill_delete_file', { slug: 'ops-handbook', path: 'references/keys.md' })).toContain('Deleted references/keys.md')
        expect((await readBrainSkill('ops-handbook')).files).toEqual([])
        expect((await listBrainSkills()).filter(item => item.name === 'Ops handbook')).toHaveLength(1)
        expect(skillExistsOwn('ops-handbook')).toBe(false)
    })

    it('neither deletes it nor makes a copy of it, and leaves the Brain skills it does not edit alone', async () => {
        const { brainSkillExists } = await import('../../skills/brain.js')
        expect(await run('skill_delete', { slug: 'ops-handbook' })).toContain('only a person removes it')
        expect(brainSkillExists('ops-handbook')).toBe(true)
        expect(await run('skill_delete_file', { slug: 'ops-handbook', path: '.' })).toContain('Could not delete')
        expect(await run('skill_delete_file', { slug: 'ops-handbook', path: '' })).toContain('Could not delete')
        expect(brainSkillExists('ops-handbook')).toBe(true)
        expect(await run('skill_create', { name: 'Ops handbook', description: 'copy', body: 'Mine.' })).toContain('change it with skill_edit')
        expect(skillExistsOwn('ops-handbook')).toBe(false)
        expect(await run('skill_edit', { slug: 'safety-rules', oldString: 'Hard', newString: 'Soft' })).toContain('is shared from the Brain and is read-only')
        expect(await run('skill_update', { slug: 'safety-rules', description: 'x', body: 'y' })).toContain('is shared from the Brain and is read-only')
    })
})

function skillExistsOwn(slug: string): boolean {
    return existsSync(resolve(skillDir(id, slug), 'SKILL.md'))
}

describe('skill_list and skill_brain_list search and bounds', () => {
    const bulkAgentId = 'bulk-skill-agent'
    const bulkTools = skillTools({ agent: { id: bulkAgentId } } as unknown as Parameters<typeof skillTools>[0])
    const runBulk = async (name: 'skill_list' | 'skill_brain_list' | 'skill_read' | 'skill_read_file', args: Record<string, unknown>): Promise<string> => {
        const execute = bulkTools[name]?.execute
        if (!execute) throw new Error(`Missing tool ${name}`)
        return (await execute(args as never, {} as never)) as string
    }

    beforeAll(async () => {
        const { writeSkill, writeSkillFile } = await import('../../skills/loader.js')
        const { createBrainSkill, setBrainSkillAudience } = await import('../../skills/brain.js')

        for (let i = 1; i <= 75; i++) {
            const n = String(i).padStart(3, '0')
            const deepKeyword = i === 70 ? ' deep-needle-reconciliation' : ''
            const desc = `Comprehensive operating procedure ${n} covering discovery, triage, QA checks, escalation criteria, and stakeholder reporting.${' Repeated domain notes for realistic size.'.repeat(8)}${deepKeyword}`
            await writeSkill(bulkAgentId, `Catalog Entry ${n}`, desc, `Follow steps for ${n}.`)
        }
        await writeSkillFile(bulkAgentId, 'catalog-entry-070', 'references/checklist.md', 'Reconciliation checklist')

        for (let i = 1; i <= 60; i++) {
            const n = String(i).padStart(3, '0')
            const created = await createBrainSkill({
                name: `Unused Brain SOP ${n}`,
                description: `Shared workspace handbook ${n} for cross-team operations.${' Extra guidance text.'.repeat(16)}${i === 55 ? ' quarterly-tax-filing' : ''}`,
                body: `Brain body ${n}.`,
                author: 'user:ada@acme.test',
            })
            await setBrainSkillAudience(created.slug, { boxes: [], coworkers: ['other-coworker'] })
        }
    })

    it('bounds unfiltered skill_list output while keeping overflow discoverable and directly readable', async () => {
        const full = await runBulk('skill_list', {})
        expect(full.length).toBeLessThan(11_000)
        expect(full).toContain('Catalog Entry 001 (catalog-entry-001)')
        expect(full).toMatch(/offset \d+/)
        const page = await runBulk('skill_list', { offset: 69 })
        expect(page).toContain('catalog-entry-070')

        // Direct read and bundled file access stay intact for overflow skills.
        const read = await runBulk('skill_read', { slug: 'catalog-entry-070' })
        expect(read).toContain('Follow steps for 070.')
        expect(read).toContain('- references/checklist.md')
        expect(await runBulk('skill_read_file', { slug: 'catalog-entry-070', path: 'references/checklist.md' })).toBe('Reconciliation checklist')
    })

    it('filters skill_list by query including keywords deep inside verbose descriptions and /slug syntax', async () => {
        const byDeepKeyword = await runBulk('skill_list', { query: 'deep-needle-reconciliation' })
        expect(byDeepKeyword).toContain('Catalog Entry 070 (catalog-entry-070)')
        expect(byDeepKeyword).not.toContain('catalog-entry-001')
        expect(byDeepKeyword.length).toBeLessThan(650)

        const bySlashSlug = await runBulk('skill_list', { query: '/catalog-entry-070' })
        expect(bySlashSlug).toContain('Catalog Entry 070 (catalog-entry-070)')

        const missing = await runBulk('skill_list', { query: 'quarterly-tax-filing' })
        expect(missing).toContain('No matching skills')
        expect(missing).not.toContain('unused-brain-sop-055')
    })

    it('filters and bounds skill_brain_list while preserving audience access controls', async () => {
        const fullBrain = await runBulk('skill_brain_list', {})
        expect(fullBrain.length).toBeLessThan(11_000)
        expect(fullBrain).toContain('Unused Brain SOP 001 (unused-brain-sop-001)')
        expect(fullBrain).toMatch(/offset \d+/)

        const foundBrain = await runBulk('skill_brain_list', { query: 'quarterly-tax-filing' })
        expect(foundBrain).toContain('Unused Brain SOP 055 (unused-brain-sop-055)')
        expect(foundBrain).not.toContain('unused-brain-sop-001')

        // Access control: reading an unjoined Brain skill is still refused.
        expect(await runBulk('skill_read', { slug: 'unused-brain-sop-055' })).toContain('skill_brain_join')
    })
})
