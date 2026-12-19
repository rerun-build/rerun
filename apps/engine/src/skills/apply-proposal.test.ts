import { mkdtempSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import type { InsertSkillProposal } from '../db/repos/skill-proposals.js'
import { vi } from 'vitest'

const dataDir = mkdtempSync(resolve(tmpdir(), 'rerun-apply-proposal-'))
process.env.RERUN_DATA_DIR = dataDir
process.env.RERUN_HUB_BASE_URL = 'https://hub.example.com'
process.env.RERUN_API_KEY = 'hub-key'

const draft = { value: { name: 'Publishing', description: 'How posts go out', body: 'Draft, review, publish.\n\nEvery post ends with a CTA.' } as unknown, fail: false, failOnceWith: null as string | null, noObject: false, plainText: '', plainPrompt: '' }

vi.mock('../agents/structured.js', () => ({
    generateStructured: async () => {
        if (draft.failOnceWith) {
            const message = draft.failOnceWith
            draft.failOnceWith = null
            throw new Error(message)
        }
        if (draft.fail) throw new Error('model is down')
        if (draft.noObject) throw new NoObjectGeneratedError({ message: 'No object generated: could not parse the response.', text: draft.plainText, response: undefined as never, usage: undefined as never, finishReason: 'stop' })
        return draft.value
    },
}))

// A custom endpoint that ignores response_format answers the skill in plain Markdown.
vi.mock('ai', async importOriginal => ({
    ...(await importOriginal<typeof import('ai')>()),
    generateText: async ({ prompt }: { prompt: string }) => {
        draft.plainPrompt = prompt
        return { text: `  ${draft.plainText}\n` }
    },
}))

const { NoObjectGeneratedError } = await import('ai')

const calls = { writtenBy: [] as any[], cliAuth: [] as { provider: string; connection: string | undefined }[], codexSync: [] as (string | undefined)[] }

vi.mock('../agents/providers.js', () => ({
    modelFor: (agent: any) => {
        calls.writtenBy.push(agent.resolved)
        return 'test-model'
    },
}))

vi.mock('../connections/cli-auth.js', () => ({
    ensureCliAuth: async (provider: string, connection: any) => {
        calls.cliAuth.push({ provider, connection: connection?.id })
        return () => {}
    },
}))

vi.mock('../connections/codex-auth.js', () => ({
    syncCodexAuth: async (connection: any) => {
        calls.codexSync.push(connection?.id)
    },
}))

const { describe, expect, it, beforeEach } = await import('vitest')
const { applySkillProposal, applyProposalPrompt } = await import('./apply-proposal.js')
const { writeSkillFolder } = await import('./loader.js')
const { SKILL_STYLE } = await import('./style.js')
const { insertSkillProposal, getSkillProposal, transitionSkillProposal } = await import('../db/repos/skill-proposals.js')
const { skillsDir, skillDir, connectionsDir } = await import('../config/paths.js')
const { rm } = await import('node:fs/promises')
const { DEFAULT_CONNECTION_MODELS, CONNECTION_TOKEN_KEY, RERUN_CONNECTION_ID, agentConfigSchema } = await import('@rerun/contracts')
const { armBudgetLatch, clearBudgetLatch } = await import('../runtime/budget-latch.js')
const { createConnection, ensureRerunConnection } = await import('../connections/store.js')
const { resolveConfiguredModel } = await import('../agents/availability.js')
const { armPlanLimitLatch, isPlanLimitLatched } = await import('../connections/plan-limits.js')
const { clearBoxBackups, writeBoxBackups } = await import('../connections/backups.js')

const id = 'applier'
const agent = { id, resolved: { connection: null, provider: 'rerun', model: 'rerun-max' } } as any

let seq = 0
type Pair = { connectionId: string | null; provider: any; model: string }

async function accepted(input: { mode: 'create' | 'edit'; slug: string | null; title: string }, pair?: Pair) {
    seq += 1
    const row = await insertSkillProposal(id, {
        ...(pair ?? {}),
        sessionId: 'session-1',
        runId: null,
        toolCallId: `call-${seq}`,
        mode: input.mode,
        slug: input.slug,
        title: input.title,
        summary: 'Always end a post with a CTA',
        instruction: 'Every post ends with a call to action.',
        fingerprint: `fp-${seq}`,
    } as InsertSkillProposal)
    await transitionSkillProposal(id, row.id, ['proposed'], 'accepted')
    return (await getSkillProposal(id, row.id))!
}

beforeEach(() => {
    calls.writtenBy = []
    calls.cliAuth = []
    calls.codexSync = []
    draft.fail = false
    draft.failOnceWith = null
    draft.noObject = false
    draft.plainText = ''
    draft.value = { name: 'Publishing', description: 'How posts go out', body: 'Draft, review, publish.\n\nEvery post ends with a CTA.' }
})

describe('applySkillProposal', () => {
    it('writes a new skill and marks the proposal applied', async () => {
        draft.value = { name: 'Weekly report', description: 'How the weekly report goes out', body: 'Pull the numbers, write it, send it.' }
        const row = await accepted({ mode: 'create', slug: null, title: 'Weekly report' })

        await applySkillProposal(agent, row)

        const written = await readFile(resolve(skillDir(id, 'weekly-report'), 'SKILL.md'), 'utf8')
        expect(written).toContain('Pull the numbers')
        const after = await getSkillProposal(id, row.id)
        expect(after?.status).toBe('applied')
        expect(after?.appliedSlug).toBe('weekly-report')
    })

    // writeSkill re-slugifies from the name, so a skill whose name drifted from its folder would
    // fork a second one on every edit.
    it('edits in place when the name no longer matches the folder', async () => {
        await writeSkillFolder(id, { slug: 'publishing', name: 'Publishing posts', description: 'How posts go out', body: 'Draft, review, publish.', files: [] })
        const before = readdirSync(skillsDir(id)).length
        draft.value = { name: 'Something else entirely', description: 'How posts go out', body: 'Draft, review, publish.\n\nEvery post ends with a CTA.' }
        const row = await accepted({ mode: 'edit', slug: 'publishing', title: 'Publishing posts' })

        await applySkillProposal(agent, row)

        expect(readdirSync(skillsDir(id)).length).toBe(before)
        const written = await readFile(resolve(skillDir(id, 'publishing'), 'SKILL.md'), 'utf8')
        expect(written).toContain('name: Publishing posts')
        expect(written).toContain('Every post ends with a CTA.')
    })

    it('leaves the skill untouched when the model fails', async () => {
        await writeSkillFolder(id, { slug: 'intact', name: 'Intact', description: 'Untouched', body: 'Original body.', files: [] })
        draft.fail = true
        const row = await accepted({ mode: 'edit', slug: 'intact', title: 'Intact' })

        await applySkillProposal(agent, row)

        expect(await readFile(resolve(skillDir(id, 'intact'), 'SKILL.md'), 'utf8')).toContain('Original body.')
        const after = await getSkillProposal(id, row.id)
        expect(after?.status).toBe('failed')
        expect(after?.error).toBe('model is down')
    })

    it('writes the skill from plain text when the model returns no JSON', async () => {
        draft.noObject = true
        draft.plainText = '## Rules\n- Alert only on US EAST incidents.'
        const row = await accepted({ mode: 'create', slug: null, title: 'Region filtering' })

        await applySkillProposal(agent, row)

        const written = await readFile(resolve(skillDir(id, 'region-filtering'), 'SKILL.md'), 'utf8')
        expect(written).toContain('name: Region filtering')
        expect(written).toContain('description: Always end a post with a CTA')
        expect(written).toContain('Alert only on US EAST incidents.')
        expect(draft.plainPrompt).toMatch(/Answer with the body only, in Markdown: no name, no description line, no frontmatter, no code fence\.$/)
        expect((await getSkillProposal(id, row.id))?.status).toBe('applied')
    })

    it('keeps the name, description and folder of the skill it edits from plain text', async () => {
        await writeSkillFolder(id, { slug: 'plain-edit', name: 'Plain edit', description: 'Original description', body: 'Original body.', files: [] })
        const before = readdirSync(skillsDir(id)).length
        draft.noObject = true
        draft.plainText = 'Revised body.'
        const row = await accepted({ mode: 'edit', slug: 'plain-edit', title: 'Something else' })

        await applySkillProposal(agent, row)

        expect(readdirSync(skillsDir(id)).length).toBe(before)
        const written = await readFile(resolve(skillDir(id, 'plain-edit'), 'SKILL.md'), 'utf8')
        expect(written).toContain('name: Plain edit')
        expect(written).toContain('description: Original description')
        expect(written).toContain('Revised body.')
        expect(written).not.toContain('Original body.')
    })

    it('stays failed with the original error when the plain-text answer is empty', async () => {
        draft.noObject = true
        draft.plainText = '   '
        const row = await accepted({ mode: 'create', slug: null, title: 'Empty draft' })

        await applySkillProposal(agent, row)

        const after = await getSkillProposal(id, row.id)
        expect(after?.status).toBe('failed')
        expect(after?.error).toBe('No object generated: could not parse the response.')
    })

    it('fails when the target skill was deleted between proposal and click', async () => {
        const row = await accepted({ mode: 'edit', slug: 'gone', title: 'Gone' })

        await applySkillProposal(agent, row)

        const after = await getSkillProposal(id, row.id)
        expect(after?.status).toBe('failed')
        expect(after?.error).toContain('no longer exists')
    })
})

// engineSlug keeps only a-z and 0-9, so a name written in Chinese gives it nothing to file the skill under.
describe('a new skill named in a non-Latin script', () => {
    it('is filed under the slug the coworker proposed and keeps its name', async () => {
        draft.value = { name: '固定安排不擅自顺延', description: '固定时段不顺延', body: '固定安排不擅自顺延到第二天。' }
        const row = await accepted({ mode: 'create', slug: 'no-auto-postpone-fixed-slots', title: '固定安排不擅自顺延' })

        await applySkillProposal(agent, row)

        const after = await getSkillProposal(id, row.id)
        expect({ status: after?.status, error: after?.error, appliedSlug: after?.appliedSlug }).toEqual({ status: 'applied', error: null, appliedSlug: 'no-auto-postpone-fixed-slots' })
        expect(await readFile(resolve(skillDir(id, 'no-auto-postpone-fixed-slots'), 'SKILL.md'), 'utf8')).toContain('name: 固定安排不擅自顺延')
    })

    it('gets a folder of its own when the coworker proposed no slug', async () => {
        draft.value = { name: '早报格式', description: '早报', body: '早报先列天气再列日程。' }
        const row = await accepted({ mode: 'create', slug: null, title: '早报格式' })

        await applySkillProposal(agent, row)

        const after = await getSkillProposal(id, row.id)
        expect(after?.status).toBe('applied')
        expect(after?.appliedSlug).toMatch(/^skill-[a-z0-9]{8}$/)
    })

    it('never overwrites another skill sitting at the proposed slug', async () => {
        await writeSkillFolder(id, { slug: 'taken-slug', name: 'Taken', description: 'Another skill', body: 'Keep me.', files: [] })
        draft.value = { name: '排期不重叠', description: '排期', body: '日程之间不能重叠。' }
        const row = await accepted({ mode: 'create', slug: 'taken-slug', title: '排期不重叠' })

        await applySkillProposal(agent, row)

        const after = await getSkillProposal(id, row.id)
        expect(after?.appliedSlug).toMatch(/^skill-[a-z0-9]{8}$/)
        expect(await readFile(resolve(skillDir(id, 'taken-slug'), 'SKILL.md'), 'utf8')).toContain('Keep me.')
    })
})

// The agent follows the box default, which is the keyless Rerun connection, while the user chats
// on a subscription picked in the composer: the case where the Rerun budget is spent.
describe('the model the skill is written with', () => {
    // Every connection gets a fresh id, so a latch armed in one test never reaches the next.
    beforeEach(async () => {
        await rm(connectionsDir(), { recursive: true, force: true })
        await clearBoxBackups()
    })

    async function rerunAgent() {
        await ensureRerunConnection()
        const config = agentConfigSchema.parse({ name: 'applier', connectionId: null, provider: null, model: null })
        return { id, config, soul: '', install: '', env: {}, resolved: await resolveConfiguredModel(config) } as any
    }

    function subscription(provider: 'claude' | 'codex', token = 'token') {
        return createConnection({ name: provider, provider, models: DEFAULT_CONNECTION_MODELS[provider], extraModels: [], keys: token ? { [CONNECTION_TOKEN_KEY[provider]!]: token } : {} })
    }

    it('writes on the Claude subscription the conversation ran on', async () => {
        const agent = await rerunAgent()
        const claude = await subscription('claude')
        const row = await accepted({ mode: 'create', slug: null, title: 'On Claude' }, { connectionId: claude.id, provider: 'claude', model: 'claude-opus-5-5' })

        await applySkillProposal(agent, row)

        expect(calls.writtenBy[0]).toMatchObject({ provider: 'claude', model: 'claude-opus-5-5' })
        expect(calls.writtenBy[0].connection.id).toBe(claude.id)
        expect(calls.cliAuth).toEqual([{ provider: 'claude', connection: claude.id }])
        expect(calls.codexSync).toEqual([])
        expect((await getSkillProposal(id, row.id))?.status).toBe('applied')
    })

    it('writes on the Codex subscription and syncs its tokens back, even when the draft fails', async () => {
        const agent = await rerunAgent()
        const codex = await subscription('codex')
        const model = DEFAULT_CONNECTION_MODELS.codex[0]
        draft.fail = true
        const row = await accepted({ mode: 'create', slug: null, title: 'On Codex' }, { connectionId: codex.id, provider: 'codex', model })

        await applySkillProposal(agent, row)

        expect(calls.writtenBy[0]).toMatchObject({ provider: 'codex', model })
        expect(calls.cliAuth).toEqual([{ provider: 'codex', connection: codex.id }])
        expect(calls.codexSync).toEqual([codex.id])
        expect((await getSkillProposal(id, row.id))?.status).toBe('failed')
    })

    it("falls back to the agent's own pair when the subscription was signed out since", async () => {
        const agent = await rerunAgent()
        const signedOut = await subscription('claude', '')
        const row = await accepted({ mode: 'create', slug: null, title: 'Signed out' }, { connectionId: signedOut.id, provider: 'claude', model: 'claude-opus-5-5' })

        await applySkillProposal(agent, row)

        expect(calls.writtenBy[0]).toBe(agent.resolved)
    })

    it("falls back to the agent's own pair when the connection is gone", async () => {
        const agent = await rerunAgent()
        const row = await accepted({ mode: 'create', slug: null, title: 'Gone connection' }, { connectionId: 'deleted', provider: 'claude', model: 'claude-opus-5-5' })

        await applySkillProposal(agent, row)

        expect(calls.writtenBy[0]).toBe(agent.resolved)
    })

    it("keeps the agent's own pair for a proposal made before the pair was recorded", async () => {
        const agent = await rerunAgent()
        const row = await accepted({ mode: 'create', slug: null, title: 'Legacy row' })

        await applySkillProposal(agent, row)

        expect(calls.writtenBy[0]).toBe(agent.resolved)
        expect(calls.cliAuth).toEqual([{ provider: 'rerun', connection: agent.resolved.connection.id }])
    })

    async function agentOn(connectionId: string, provider: 'claude' | 'codex', model: string) {
        const config = agentConfigSchema.parse({ name: 'applier', connectionId, provider, model })
        return { id, config, soul: '', install: '', env: {}, resolved: await resolveConfiguredModel(config) } as any
    }

    it('writes on the first free backup when the subscription the conversation ran on is out', async () => {
        await ensureRerunConnection()
        const spent = await subscription('claude')
        const backup = await subscription('codex')
        const backupModel = DEFAULT_CONNECTION_MODELS.codex[0]!
        await writeBoxBackups({ backups: [{ connectionId: backup.id, model: backupModel }], rerunCreditLastResort: false })
        armPlanLimitLatch(spent.id)
        const agent = await agentOn(spent.id, 'claude', 'claude-haiku-5-5')
        const row = await accepted({ mode: 'create', slug: null, title: 'Spent Claude' }, { connectionId: spent.id, provider: 'claude', model: 'claude-haiku-5-5' })

        await applySkillProposal(agent, row)

        expect(calls.writtenBy[0]).toMatchObject({ provider: 'codex', model: backupModel })
        expect(calls.writtenBy[0].connection.id).toBe(backup.id)
        expect(calls.cliAuth).toEqual([{ provider: 'codex', connection: backup.id }])
        expect((await getSkillProposal(id, row.id))?.status).toBe('applied')
    })

    it('writes on the model the coworker was moved to since, when the proposal subscription is out', async () => {
        await ensureRerunConnection()
        const spent = await subscription('claude')
        const moved = await subscription('codex')
        const movedModel = DEFAULT_CONNECTION_MODELS.codex[0]!
        armPlanLimitLatch(spent.id)
        const agent = await agentOn(moved.id, 'codex', movedModel)
        const row = await accepted({ mode: 'create', slug: null, title: 'Moved' }, { connectionId: spent.id, provider: 'claude', model: 'claude-haiku-5-5' })

        await applySkillProposal(agent, row)

        expect(calls.writtenBy[0]).toBe(agent.resolved)
        expect(calls.writtenBy[0].connection.id).toBe(moved.id)
    })

    it('keeps the proposal subscription when no backup is free, so the row says why', async () => {
        await ensureRerunConnection()
        const spent = await subscription('claude')
        armPlanLimitLatch(spent.id)
        const agent = await agentOn(spent.id, 'claude', 'claude-haiku-5-5')
        const row = await accepted({ mode: 'create', slug: null, title: 'Nowhere to go' }, { connectionId: spent.id, provider: 'claude', model: 'claude-haiku-5-5' })

        await applySkillProposal(agent, row)

        expect(calls.writtenBy).toHaveLength(1)
        expect(calls.writtenBy[0].connection.id).toBe(spent.id)
    })

    it('goes to a backup rather than the Rerun credit when the coworker only follows a Rerun default', async () => {
        const agent = await rerunAgent()
        const spent = await subscription('claude')
        const backup = await subscription('codex')
        await writeBoxBackups({ backups: [{ connectionId: backup.id, model: DEFAULT_CONNECTION_MODELS.codex[0]! }], rerunCreditLastResort: false })
        armPlanLimitLatch(spent.id)
        const row = await accepted({ mode: 'create', slug: null, title: 'Rerun default' }, { connectionId: spent.id, provider: 'claude', model: 'claude-haiku-5-5' })

        await applySkillProposal(agent, row)

        expect(calls.writtenBy.map(run => run.connection.id)).toEqual([backup.id])
    })

    it('never spends the Rerun credit of a default the coworker follows when no backup is free', async () => {
        const agent = await rerunAgent()
        const spent = await subscription('claude')
        armPlanLimitLatch(spent.id)
        const row = await accepted({ mode: 'create', slug: null, title: 'Rerun default, no backup' }, { connectionId: spent.id, provider: 'claude', model: 'claude-haiku-5-5' })

        await applySkillProposal(agent, row)

        expect(calls.writtenBy.map(run => run.connection.id)).toEqual([spent.id])
    })

    it('writes on the model picked in the conversation since, when the proposal subscription is out', async () => {
        const agent = await rerunAgent()
        const spent = await subscription('claude')
        const picked = await subscription('codex')
        const pickedModel = DEFAULT_CONNECTION_MODELS.codex[0]!
        armPlanLimitLatch(spent.id)
        const row = await accepted({ mode: 'create', slug: null, title: 'Picked' }, { connectionId: spent.id, provider: 'claude', model: 'claude-haiku-5-5' })

        await applySkillProposal(agent, row, { connectionId: picked.id, model: pickedModel })

        expect(calls.writtenBy[0]).toMatchObject({ provider: 'codex', model: pickedModel })
        expect(calls.writtenBy[0].connection.id).toBe(picked.id)
        expect((await getSkillProposal(id, row.id))?.status).toBe('applied')
    })

    it('skips a pick still on the spent subscription and goes to a backup', async () => {
        const agent = await rerunAgent()
        const spent = await subscription('claude')
        const backup = await subscription('codex')
        await writeBoxBackups({ backups: [{ connectionId: backup.id, model: DEFAULT_CONNECTION_MODELS.codex[0]! }], rerunCreditLastResort: false })
        armPlanLimitLatch(spent.id)
        const row = await accepted({ mode: 'create', slug: null, title: 'Same pick' }, { connectionId: spent.id, provider: 'claude', model: 'claude-haiku-5-5' })

        await applySkillProposal(agent, row, { connectionId: spent.id, model: 'claude-opus-5-5' })

        expect(calls.writtenBy.map(run => run.connection.id)).toEqual([backup.id])
    })

    it('skips the Rerun credit picked in the conversation once its budget is spent', async () => {
        const agent = await rerunAgent()
        const spent = await subscription('claude')
        armPlanLimitLatch(spent.id)
        armBudgetLatch()
        const row = await accepted({ mode: 'create', slug: null, title: 'Rerun spent' }, { connectionId: spent.id, provider: 'claude', model: 'claude-haiku-5-5' })

        try {
            await applySkillProposal(agent, row, { connectionId: RERUN_CONNECTION_ID, model: agent.resolved.model })
        } finally {
            clearBudgetLatch()
        }

        expect(calls.writtenBy.map(run => run.connection.id)).toEqual([spent.id])
    })

    it('writes on the model the coworker was moved to in the same click when the job finds out the limit', async () => {
        await ensureRerunConnection()
        const spent = await subscription('claude')
        const moved = await subscription('codex')
        draft.failOnceWith = "You've hit your session limit · resets 3pm"
        const agent = await agentOn(moved.id, 'codex', DEFAULT_CONNECTION_MODELS.codex[0]!)
        const row = await accepted({ mode: 'create', slug: null, title: 'Moved, found out' }, { connectionId: spent.id, provider: 'claude', model: 'claude-haiku-5-5' })

        await applySkillProposal(agent, row)

        expect(calls.writtenBy.map(run => run.connection.id)).toEqual([spent.id, moved.id])
        expect((await getSkillProposal(id, row.id))?.status).toBe('applied')
    })

    it('latches a subscription the job is the first to find out and carries on once on a backup', async () => {
        await ensureRerunConnection()
        const spent = await subscription('claude')
        const backup = await subscription('codex')
        const backupModel = DEFAULT_CONNECTION_MODELS.codex[0]!
        await writeBoxBackups({ backups: [{ connectionId: backup.id, model: backupModel }], rerunCreditLastResort: false })
        draft.failOnceWith = "You've hit your weekly limit · resets Nov 30"
        const agent = await agentOn(spent.id, 'claude', 'claude-haiku-5-5')
        const row = await accepted({ mode: 'create', slug: null, title: 'Found out' }, { connectionId: spent.id, provider: 'claude', model: 'claude-haiku-5-5' })

        await applySkillProposal(agent, row)

        expect(calls.writtenBy.map(run => run.connection.id)).toEqual([spent.id, backup.id])
        expect(calls.cliAuth).toEqual([
            { provider: 'claude', connection: spent.id },
            { provider: 'codex', connection: backup.id },
        ])
        expect(calls.codexSync).toEqual([backup.id])
        expect(isPlanLimitLatched(spent.id)).toBe(true)
        expect((await getSkillProposal(id, row.id))?.status).toBe('applied')
    })

    const ORGANIZATION_REFUSED = 'Your organization has disabled Claude subscription access for Claude Code · Use an Anthropic API key instead, or ask your admin to enable access'

    it('writes on the model picked in the conversation when the proposal subscription refuses access since', async () => {
        const agent = await rerunAgent()
        const claude = await subscription('claude')
        const sol = await subscription('codex')
        draft.failOnceWith = ORGANIZATION_REFUSED
        const row = await accepted({ mode: 'create', slug: null, title: 'Refused since' }, { connectionId: claude.id, provider: 'claude', model: 'claude-sonnet-5-5' })

        await applySkillProposal(agent, row, { connectionId: sol.id, model: 'gpt-6.2-sol' })

        expect(calls.writtenBy.map(run => `${run.connection.id}:${run.model}`)).toEqual([`${claude.id}:claude-sonnet-5-5`, `${sol.id}:gpt-6.2-sol`])
        expect(isPlanLimitLatched(claude.id)).toBe(false)
        expect((await getSkillProposal(id, row.id))?.status).toBe('applied')
    })

    it("writes on the coworker's own model when a click that carries no model meets the refusal", async () => {
        await ensureRerunConnection()
        const claude = await subscription('claude')
        const sol = await subscription('codex')
        draft.failOnceWith = ORGANIZATION_REFUSED
        const agent = await agentOn(sol.id, 'codex', 'gpt-6.2-sol')
        const row = await accepted({ mode: 'create', slug: null, title: 'Refused, no pick' }, { connectionId: claude.id, provider: 'claude', model: 'claude-sonnet-5-5' })

        await applySkillProposal(agent, row)

        expect(calls.writtenBy.map(run => run.connection.id)).toEqual([claude.id, sol.id])
        expect((await getSkillProposal(id, row.id))?.status).toBe('applied')
    })

    it('writes on another model of the same connection when only the proposal model is refused', async () => {
        const agent = await rerunAgent()
        const codex = await subscription('codex')
        draft.failOnceWith = 'The model gpt-6-sol has been retired'
        const row = await accepted({ mode: 'create', slug: null, title: 'Same connection, other model' }, { connectionId: codex.id, provider: 'codex', model: 'gpt-6-sol' })

        await applySkillProposal(agent, row, { connectionId: codex.id, model: 'gpt-6.2-sol' })

        expect(calls.writtenBy.map(run => `${run.connection.id}:${run.model}`)).toEqual([`${codex.id}:gpt-6-sol`, `${codex.id}:gpt-6.2-sol`])
        expect(isPlanLimitLatched(codex.id)).toBe(false)
        expect((await getSkillProposal(id, row.id))?.status).toBe('applied')
    })

    it('keeps the refusal on the row when no other model may write the skill', async () => {
        const agent = await rerunAgent()
        const claude = await subscription('claude')
        draft.failOnceWith = ORGANIZATION_REFUSED
        const row = await accepted({ mode: 'create', slug: null, title: 'Refused, nowhere else' }, { connectionId: claude.id, provider: 'claude', model: 'claude-sonnet-5-5' })

        await applySkillProposal(agent, row)

        expect(calls.writtenBy.map(run => run.connection.id)).toEqual([claude.id])
        const after = await getSkillProposal(id, row.id)
        expect(after?.status).toBe('failed')
        expect(after?.error).toBe(ORGANIZATION_REFUSED)
    })
})

describe('applyProposalPrompt', () => {
    it('hands the model the current body when editing', () => {
        const prompt = applyProposalPrompt({
            title: 'Publishing',
            instructions: ['Every post ends with a CTA.'],
            current: { name: 'Publishing', description: 'How posts go out', body: 'Draft, review, publish.' },
            others: [],
        })
        expect(prompt).toContain('Draft, review, publish.')
        expect(prompt).toContain('Keep the name unchanged')
    })

    it('names the neighbouring skills when creating', () => {
        const prompt = applyProposalPrompt({
            title: 'Weekly report',
            instructions: ['Send it on Friday.'],
            current: null,
            others: [{ slug: 'publishing', name: 'Publishing', description: 'How posts go out' }],
        })
        expect(prompt).toContain('- Publishing: How posts go out')
        expect(prompt).not.toContain('Keep the name unchanged')
    })

    it('asks for a terse skill when creating and when editing', () => {
        const rules = { title: 'Weekly report', instructions: ['Send it on Friday.'], others: [] }
        const creating = applyProposalPrompt({ ...rules, current: null })
        const editing = applyProposalPrompt({ ...rules, current: { name: 'Weekly report', description: 'The Friday report', body: 'Draft, send.' } })
        for (const prompt of [creating, editing]) expect(prompt).toContain(SKILL_STYLE)
        expect(editing).toContain('keep every other line exactly as it is')
    })

    it('bounds large verbose neighbour lists while keeping existing skills visible', () => {
        const others = Array.from({ length: 120 }, (_, i) => ({
            slug: `skill-${String(i + 1).padStart(3, '0')}`,
            name: `Skill ${String(i + 1).padStart(3, '0')}`,
            description: `Detailed operational runbook for domain ${i + 1} covering onboarding, auditing, escalations, SLAs, templates, and review rules. `.repeat(4),
        }))
        const rawNeighboursChars = others.map(s => `- ${s.name}: ${s.description}`).join('\n').length
        const prompt = applyProposalPrompt({
            title: 'Invoice check',
            instructions: ['Compare totals before approval.'],
            current: null,
            others,
        })
        expect(rawNeighboursChars).toBeGreaterThan(60_000)
        expect(prompt.length).toBeLessThan(7_500)
        expect(prompt).toContain('- Skill 001: ')
        expect(prompt).toContain('Other skills (names only):')
        expect(prompt).toContain('skill-035')
    })
})
