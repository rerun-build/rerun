import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-brain-skills-routes-'))
process.env.RERUN_API_KEY = ''

const { describe, expect, it, beforeAll } = await import('vitest')
const { mkdir, writeFile } = await import('node:fs/promises')
const { existsSync } = await import('node:fs')
const { createServer } = await import('../server.js')
const { agentConfigSchema } = await import('../../agents/types.js')
const { writeAgentConfig } = await import('../../agents/config-write.js')
const { agentDir, skillDir } = await import('../../config/paths.js')
const { buildSkillIndex } = await import('../../skills/index.js')
const { setAgentBoxes } = await import('../../brain/boxes.js')
const { brainSkillsDir } = await import('../../config/paths.js')
const { getBrainDb } = await import('../../db/brainDb.js')

const app = createServer()
const sales = 'sales'
const support = 'support'

type BrainSkill = { slug: string; name: string; description: string; body: string; files: string[]; author: string | null; addedAt: string; updatedAt: string; audience: { boxes: string[]; coworkers: string[] } | null; editors: string[]; joinLocked: boolean }

function send(method: string, path: string, body?: unknown) {
    return app.request(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
}

async function brainSlugs(): Promise<string[]> {
    return ((await (await send('GET', '/brain/skills')).json()) as { skills: BrainSkill[] }).skills.map(s => s.slug)
}

// A meta file from before the versions arrives with a brain.db that holds no copy of it: the engine takes
// it as it is instead of putting its own back.
async function restoreOlderMeta(content: string): Promise<void> {
    await writeFile(resolve(brainSkillsDir(), '.brain-skills.json'), content, 'utf8')
    await (await getBrainDb()).execute('DELETE FROM brain_skill_meta')
}

async function summaries(agentId: string): Promise<string[]> {
    return ((await (await send('GET', `/agents/${agentId}/skills?summary=1`)).json()) as { skills: { slug: string }[] }).skills.map(s => s.slug)
}

beforeAll(async () => {
    for (const id of [sales, support, 'beck', 'fred', 'assistant', 'ivy']) {
        await mkdir(agentDir(id), { recursive: true })
        await writeAgentConfig(id, agentConfigSchema.parse({ name: id }))
    }
})

describe('Brain skill routes', () => {
    it('starts empty', async () => {
        expect(await brainSlugs()).toEqual([])
    })

    it('creates a skill with its author and dates', async () => {
        const res = await send('POST', '/brain/skills', { name: 'Brand voice', description: 'Write like Acme', body: 'Short sentences.', author: 'user:ada@acme.test' })
        expect(res.status).toBe(201)
        const skill = (await res.json()) as BrainSkill
        expect(skill).toMatchObject({ slug: 'brand-voice', name: 'Brand voice', description: 'Write like Acme', body: 'Short sentences.', files: [], author: 'user:ada@acme.test' })
        expect(Date.parse(skill.addedAt)).not.toBeNaN()
        expect(Date.parse(skill.updatedAt)).not.toBeNaN()
    })

    it('refuses a second skill under the same name, and one without a body', async () => {
        expect((await send('POST', '/brain/skills', { name: 'Brand voice', body: 'Again.', author: 'user:ada@acme.test' })).status).toBe(409)
        expect((await send('POST', '/brain/skills', { name: 'Empty', body: '  ', author: 'user:ada@acme.test' })).status).toBe(400)
    })

    it('takes a name made of punctuation alone under a slug of its own', async () => {
        const res = await send('POST', '/brain/skills', { name: '!!!', body: 'Steps.', author: 'user:ada@acme.test' })
        expect(res.status).toBe(201)
        const skill = (await res.json()) as BrainSkill
        expect(skill.slug).toMatch(/^skill-[0-9a-z]{8}$/)
        expect((await send('DELETE', `/brain/skills/${skill.slug}`)).status).toBe(204)
    })

    it('takes a name slugify cannot spell, once', async () => {
        const res = await send('POST', '/brain/skills', { name: '週次レポート', body: 'Steps.', author: 'user:ada@acme.test' })
        expect(res.status).toBe(201)
        const skill = (await res.json()) as BrainSkill
        expect(skill.name).toBe('週次レポート')
        expect(skill.slug).toMatch(/^skill-[0-9a-z]{8}$/)
        expect((await send('POST', '/brain/skills', { name: '週次レポート', body: 'Again.', author: 'user:ada@acme.test' })).status).toBe(409)
        expect((await send('DELETE', `/brain/skills/${skill.slug}`)).status).toBe(204)
    })

    it('edits the description and the body, keeping the name and the author', async () => {
        const res = await send('PATCH', '/brain/skills/brand-voice', { body: 'One idea per sentence.' })
        expect(res.status).toBe(200)
        expect(await res.json()).toMatchObject({ name: 'Brand voice', description: 'Write like Acme', body: 'One idea per sentence.', author: 'user:ada@acme.test' })
    })

    it('is offered to every coworker, behind a skill of its own under the same slug', async () => {
        await send('POST', `/agents/${support}/skills`, { name: 'Brand voice', body: 'Support version.' })
        expect(await summaries(sales)).toEqual(['brand-voice'])
        expect(await summaries(support)).toEqual(['brand-voice'])
        expect(((await (await send('GET', `/agents/${support}/skills/brand-voice`)).json()) as BrainSkill).body).toBe('Support version.')
        expect(await buildSkillIndex(sales)).toContain('- Brand voice (slug: brand-voice): Write like Acme [shared from the Brain]')
        expect(await buildSkillIndex(support)).not.toContain('[shared from the Brain]')
        expect(((await (await send('GET', `/agents/${sales}/skills`)).json()) as { skills: unknown[] }).skills).toEqual([])
    })

    it('moves a coworker skill into the Brain with its files', async () => {
        await send('POST', `/agents/${sales}/skills`, { name: 'Discovery call', description: 'Six questions', body: 'Ask the six questions.' })
        await mkdir(resolve(skillDir(sales, 'discovery-call'), 'references'), { recursive: true })
        await writeFile(resolve(skillDir(sales, 'discovery-call'), 'references', 'questions.md'), '1. Why now?', 'utf8')

        const res = await send('POST', '/brain/skills/share', { agentId: sales, slug: 'discovery-call', author: 'agent:sales' })
        expect(res.status).toBe(201)
        expect(await res.json()).toMatchObject({ slug: 'discovery-call', body: 'Ask the six questions.', files: ['references/questions.md'], author: 'agent:sales' })
        expect(existsSync(skillDir(sales, 'discovery-call'))).toBe(false)
        expect(await brainSlugs()).toEqual(['brand-voice', 'discovery-call'])
        expect(await summaries(support)).toEqual(['brand-voice', 'discovery-call'])
    })

    it('refuses to share a skill already in the Brain, a missing one, or one of an unknown coworker', async () => {
        expect((await send('POST', '/brain/skills/share', { agentId: support, slug: 'brand-voice', author: 'agent:support' })).status).toBe(409)
        expect(((await (await send('GET', `/agents/${support}/skills/brand-voice`)).json()) as BrainSkill).body).toBe('Support version.')
        expect((await send('POST', '/brain/skills/share', { agentId: sales, slug: 'nope', author: 'agent:sales' })).status).toBe(404)
        expect((await send('POST', '/brain/skills/share', { agentId: 'ghost', slug: 'brand-voice', author: 'agent:ghost' })).status).toBe(404)
    })

    it('deletes a skill for every coworker', async () => {
        expect((await send('DELETE', '/brain/skills/discovery-call')).status).toBe(204)
        expect(await brainSlugs()).toEqual(['brand-voice'])
        expect(await summaries(sales)).toEqual(['brand-voice'])
        expect((await send('GET', '/brain/skills/discovery-call')).status).toBe(404)
        expect((await send('DELETE', '/brain/skills/discovery-call')).status).toBe(404)
    })
})

describe('Brain skill audience', () => {
    beforeAll(async () => {
        await setAgentBoxes({ beck: 'box-site', fred: 'box-site', assistant: 'box-office', ivy: 'box-office' })
        await send('POST', '/brain/skills', { name: 'Planning QC', description: 'Hold points', body: 'Check the hold points.', author: 'user:ada@acme.test' })
    })

    it('is the whole workspace until someone chooses', async () => {
        expect(((await (await send('GET', '/brain/skills/planning-qc')).json()) as BrainSkill).audience).toBeNull()
        for (const id of ['beck', 'fred', 'assistant', 'ivy']) expect(await summaries(id)).toContain('planning-qc')
    })

    it('reaches the coworkers of a Box and the ones named, and nobody else', async () => {
        const res = await send('PUT', '/brain/skills/planning-qc/audience', { audience: { boxes: ['box-site'], coworkers: ['assistant', 'assistant'] } })
        expect(res.status).toBe(200)
        expect(((await res.json()) as BrainSkill).audience).toEqual({ boxes: ['box-site'], coworkers: ['assistant'] })
        expect(await summaries('beck')).toContain('planning-qc')
        expect(await summaries('fred')).toContain('planning-qc')
        expect(await summaries('assistant')).toContain('planning-qc')
        expect(await summaries('ivy')).not.toContain('planning-qc')
        expect(await buildSkillIndex('ivy')).toContain('skill_brain_list')
        // RER-1631: a coworker that only reads its skills cannot join one of the Brain.
        expect(await buildSkillIndex('ivy', { offersBrain: false })).not.toContain('skill_brain_list')
        expect(await buildSkillIndex('beck')).toContain('Planning QC (slug: planning-qc)')
    })

    it('reaches a coworker that joins a Box of the audience later, with nothing else to do', async () => {
        await setAgentBoxes({ beck: 'box-site', fred: 'box-site', assistant: 'box-office', ivy: 'box-site' })
        expect(await summaries('ivy')).toContain('planning-qc')
        await setAgentBoxes({ beck: 'box-site', fred: 'box-site', assistant: 'box-office', ivy: 'box-office' })
    })

    it('hands every coworker that uses it the change made in the Brain', async () => {
        await send('PATCH', '/brain/skills/planning-qc', { body: 'Check the hold points twice.' })
        const index = await send('GET', `/agents/beck/skills?summary=1`)
        expect(index.status).toBe(200)
        expect(((await (await send('GET', '/brain/skills/planning-qc')).json()) as BrainSkill).body).toBe('Check the hold points twice.')
    })

    it('goes back to the whole workspace', async () => {
        await send('PUT', '/brain/skills/planning-qc/audience', { audience: null })
        expect(await summaries('ivy')).toContain('planning-qc')
        expect((await send('PUT', '/brain/skills/nope/audience', { audience: null })).status).toBe(404)
        expect((await send('PUT', '/brain/skills/planning-qc/audience', { audience: { boxes: 'x' } })).status).toBe(400)
    })

    it('shares a coworker skill with the audience chosen, the coworker it came from always kept', async () => {
        await send('POST', `/agents/beck/skills`, { name: 'Estimating', description: 'Takeoffs', body: 'Measure the drawings.' })
        const res = await send('POST', '/brain/skills/share', { agentId: 'beck', slug: 'estimating', author: 'agent:beck', audience: { boxes: [], coworkers: ['assistant'] } })
        expect(res.status).toBe(201)
        expect(((await res.json()) as BrainSkill).audience).toEqual({ boxes: [], coworkers: ['beck', 'assistant'] })
        expect(await summaries('beck')).toContain('estimating')
        expect(await summaries('assistant')).toContain('estimating')
        expect(await summaries('fred')).not.toContain('estimating')
    })

    it('reads an entry written before the audience existed as the whole workspace', async () => {
        const { readFile } = await import('node:fs/promises')
        const metaPath = resolve(brainSkillsDir(), '.brain-skills.json')
        const meta = JSON.parse(await readFile(metaPath, 'utf8')) as Record<string, Record<string, unknown>>
        await restoreOlderMeta(JSON.stringify({ ...meta, 'planning-qc': { author: 'user:ada@acme.test', addedAt: '2026-11-01T00:00:00.000Z' } }))
        expect(((await (await send('GET', '/brain/skills/planning-qc')).json()) as BrainSkill).audience).toBeNull()
        expect(await summaries('ivy')).toContain('planning-qc')
        expect(((await (await send('GET', '/brain/skills/estimating')).json()) as BrainSkill).audience).toEqual({ boxes: [], coworkers: ['beck', 'assistant'] })
    })
})

describe('Brain skill editors', () => {
    beforeAll(async () => {
        await send('POST', '/brain/skills', { name: 'Site diary', description: 'Daily log', body: 'Weather, crew, deliveries.', author: 'user:ada@acme.test' })
        await send('PUT', '/brain/skills/site-diary/audience', { audience: { boxes: ['box-site'], coworkers: [] } })
    })

    it('has none until an admin names them', async () => {
        expect(((await (await send('GET', '/brain/skills/site-diary')).json()) as BrainSkill).editors).toEqual([])
    })

    it('names editors without touching who uses the skill', async () => {
        const res = await send('PUT', '/brain/skills/site-diary/editors', { editors: ['fred', 'fred', 'assistant'] })
        expect(res.status).toBe(200)
        const skill = (await res.json()) as BrainSkill
        expect(skill.editors).toEqual(['fred', 'assistant'])
        expect(skill.audience).toEqual({ boxes: ['box-site'], coworkers: [] })
        await send('PUT', '/brain/skills/site-diary/audience', { audience: { boxes: ['box-site'], coworkers: ['ivy'] } })
        expect(((await (await send('GET', '/brain/skills/site-diary')).json()) as BrainSkill).editors).toEqual(['fred', 'assistant'])
        expect((await send('PUT', '/brain/skills/nope/editors', { editors: [] })).status).toBe(404)
        expect((await send('PUT', '/brain/skills/site-diary/editors', { editors: 'fred' })).status).toBe(400)
    })

    it('reads an entry written before the editors existed as no editor', async () => {
        const { readFile } = await import('node:fs/promises')
        const metaPath = resolve(brainSkillsDir(), '.brain-skills.json')
        const meta = JSON.parse(await readFile(metaPath, 'utf8')) as Record<string, Record<string, unknown>>
        await restoreOlderMeta(JSON.stringify({ ...meta, 'site-diary': { author: 'user:ada@acme.test', addedAt: '2026-11-01T00:00:00.000Z', audience: null } }))
        expect(((await (await send('GET', '/brain/skills/site-diary')).json()) as BrainSkill).editors).toEqual([])
    })
})

describe('Brain skill versions and join lock', () => {
    beforeAll(async () => {
        await send('POST', '/brain/skills', { name: 'Handover', description: 'End of shift', body: 'Write the log.', author: 'user:ada@acme.test' })
    })

    it('lists the versions with their author, reads one and restores it', async () => {
        expect((await send('PATCH', '/brain/skills/handover', { body: 'Write the log and sign it.', author: 'user:bo@acme.test' })).status).toBe(200)
        const { revisions } = (await (await send('GET', '/brain/skills/handover/revisions')).json()) as { revisions: { id: string; hash: string; author: string; kind: string }[] }
        expect(revisions.map(revision => [revision.kind, revision.author])).toEqual([
            ['write', 'user:bo@acme.test'],
            ['write', 'user:ada@acme.test'],
        ])
        const first = (await (await send('GET', `/brain/skills/handover/revisions/${revisions[1]!.id}`)).json()) as { body: string }
        expect(first.body).toBe('Write the log.')
        expect((await send('GET', '/brain/skills/handover/revisions/nope')).status).toBe(404)
        expect((await send('POST', `/brain/skills/handover/revert/${revisions[1]!.id}`, { author: 'user:ada@acme.test', expectedHash: 'stale' })).status).toBe(409)
        const restored = await send('POST', `/brain/skills/handover/revert/${revisions[1]!.id}`, { author: 'user:ada@acme.test', expectedHash: revisions[0]!.hash })
        expect(restored.status).toBe(200)
        expect(((await restored.json()) as BrainSkill).body).toBe('Write the log.')
    })

    it('locks joining without touching who uses the skill', async () => {
        const res = await send('PUT', '/brain/skills/handover/join-lock', { locked: true })
        expect(res.status).toBe(200)
        expect(((await res.json()) as BrainSkill).joinLocked).toBe(true)
        expect(((await (await send('GET', '/brain/skills/handover')).json()) as BrainSkill).audience).toBeNull()
        expect((await send('PUT', '/brain/skills/handover/join-lock', { locked: 'yes' })).status).toBe(400)
        expect((await send('PUT', '/brain/skills/nope/join-lock', { locked: true })).status).toBe(404)
    })
})
