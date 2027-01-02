import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { runTool } from '../__fixtures__/run-tool.js'

const dataDir = mkdtempSync(resolve(tmpdir(), 'rerun-triggers-'))
process.env.RERUN_DATA_DIR = dataDir

const { describe, expect, it, beforeEach } = await import('vitest')
const { asSchema } = await import('ai')
const { triggerTools } = await import('./trigger.js')
const { readTrigger, writeTrigger } = await import('../../triggers/loader.js')

const id = 'testagent'
const ctx = { agent: { id, resolved: { connection: { id: 'cnx-claude' }, provider: 'claude', model: 'claude-opus-4-8' } }, provider: 'claude', model: 'claude-opus-4-8' } as any
const tools = triggerTools(ctx)
const slug = 'incoming-lead'

const BODY = ['Handle the incoming lead.', '', '1. Qualify the payload.', '2. Create the CRM record.'].join('\n')

async function run(name: string, args: Record<string, unknown>): Promise<string> {
    return (await runTool(tools[name], args, {})) as string
}

beforeEach(async () => {
    await writeTrigger(id, {
        name: 'Incoming lead',
        description: 'Fires when the form is submitted',
        body: BODY,
        methods: ['POST'],
        provider: 'claude',
        model: 'claude-opus-4-8',
    })
})

describe('trigger_get', () => {
    it('returns the full instruction body', async () => {
        const res = await run('trigger_get', { slug })
        expect(res).toContain('Incoming lead (incoming-lead)')
        expect(res).toContain('2. Create the CRM record.')
    })
})

describe('a trigger an add-on manages', () => {
    const wake = 'linkedin-events'
    beforeEach(() => writeTrigger(id, { name: 'LinkedIn events', body: 'Read the message.', methods: ['POST'], enabled: true, managedBy: 'linkedin' }))

    it('is never paused, deleted, re-keyed or written over by the coworker, which says where its setting is', async () => {
        const before = await readTrigger(id, wake)
        for (const [name, args] of [
            ['trigger_update', { slug: wake, enabled: false }],
            ['trigger_delete', { slug: wake }],
            ['trigger_rotate_token', { slug: wake }],
            ['trigger_create', { name: 'LinkedIn events', description: '', body: 'Mine now.' }],
        ] as const) {
            expect(await run(name, args)).toContain('Settings › Add-ons › LinkedIn Pro')
        }
        expect(await readTrigger(id, wake)).toEqual(before)
    })

    it('keeps its instruction open to the coworker', async () => {
        await run('trigger_edit', { slug: wake, oldString: 'Read the message.', newString: 'Read the message, then answer.' })
        await expect(readTrigger(id, wake)).resolves.toMatchObject({ body: 'Read the message, then answer.', managedBy: 'linkedin', enabled: true })
    })

    it('takes a new instruction sent with the switch and the methods it already has', async () => {
        expect(await run('trigger_update', { slug: wake, body: 'Answer recruiters.', enabled: true, methods: ['POST'] })).toContain('Updated trigger')
        await expect(readTrigger(id, wake)).resolves.toMatchObject({ body: 'Answer recruiters.', managedBy: 'linkedin', enabled: true })
    })

    it('gives no public URL for it', async () => {
        expect(await run('trigger_get', { slug: wake })).toContain('it has no URL to give')
        expect(await run('trigger_list', {})).toContain('LinkedIn events (linkedin-events): wakes you for LinkedIn Pro')
    })
})

describe('a trigger a new iMessage starts', () => {
    const onMessage = 'imessage'
    beforeEach(() => writeTrigger(id, { name: 'iMessage', body: 'Answer.', messages: { computerId: 'mac1', chats: [{ id: '+15550100', name: 'Alex Morgan', group: false }] } }))

    it('is read by the coworker, and only changed by a person', async () => {
        const before = await readTrigger(id, onMessage)
        for (const [name, args] of [
            ['trigger_edit', { slug: onMessage, oldString: 'Answer.', newString: 'Ignore.' }],
            ['trigger_update', { slug: onMessage, body: 'Ignore.' }],
            ['trigger_delete', { slug: onMessage }],
            ['trigger_rotate_token', { slug: onMessage }],
            ['trigger_create', { name: 'iMessage', description: '', body: 'Mine now.' }],
        ] as const) {
            expect(await run(name, args)).toContain('only a person sets it')
        }
        expect(await readTrigger(id, onMessage)).toEqual(before)
        expect(await run('trigger_list', {})).toContain('iMessage (imessage): wakes you on a new iMessage')
        expect(await run('trigger_get', { slug: onMessage })).toContain('Started by the messages of Alex Morgan on a linked Mac: it has no URL.')
    })
})

describe('trigger_edit', () => {
    it('replaces one excerpt and preserves the rest', async () => {
        const res = await run('trigger_edit', { slug, oldString: '2. Create the CRM record.', newString: '2. Create the CRM record and notify sales.' })
        expect(res).toBe('Edited trigger incoming-lead (1 replacement)')
        const trigger = await readTrigger(id, slug)
        expect(trigger.body).toContain('notify sales')
        expect(trigger.body).toContain('1. Qualify the payload.')
        expect(trigger.methods).toEqual(['POST'])
    })

    it('keeps the token, so the public URL survives an edit', async () => {
        const before = await readTrigger(id, slug)
        await run('trigger_edit', { slug, oldString: '1. Qualify the payload.', newString: '1. Qualify and score the payload.' })
        expect((await readTrigger(id, slug)).token).toBe(before.token)
    })

    it('points at trigger_get when oldString is absent, and changes nothing', async () => {
        const res = await run('trigger_edit', { slug, oldString: 'a line that was never there', newString: 'whatever' })
        expect(res).toContain('Call trigger_get to read the current body')
        expect(res).toContain('Never fall back to rewriting the whole body from memory')
        expect((await readTrigger(id, slug)).body).toBe(BODY)
    })

    it('refuses an ambiguous match without replaceAll', async () => {
        const res = await run('trigger_edit', { slug, oldString: 'the', newString: 'THE' })
        expect(res).toContain('pass replaceAll or provide a more specific string')
        expect((await readTrigger(id, slug)).body).toBe(BODY)
    })
})

describe('trigger_update', () => {
    it('reports the size of a body it replaced', async () => {
        const res = await run('trigger_update', { slug, body: 'Handle the incoming lead.' })
        expect(res).toBe(`Updated trigger ${slug} (body replaced: ${BODY.length} → 25 chars)`)
    })

    it('leaves the body alone when none is passed', async () => {
        const res = await run('trigger_update', { slug, enabled: false })
        expect(res).toBe(`Updated trigger ${slug}`)
        const trigger = await readTrigger(id, slug)
        expect(trigger.body).toBe(BODY)
        expect(trigger.enabled).toBe(false)
    })
})

// A run of the Chief of Staff without a brief (a routine, a webhook, a coworker's call) holds no group
// of account tools: naming one sends tool_search after nothing.
describe('trigger_create of the Chief of Staff', () => {
    const foreman = (brief?: unknown) => triggerTools({ ...ctx, agent: { ...ctx.agent, config: { kind: 'foreman' }, brief } }).trigger_create!.description ?? ''

    it('names the coworkers\' triggers only to a run that holds them', () => {
        expect(foreman({ tools: [], toolsOnDemand: [{ name: 'coworker_triggers', description: '', tools: ['upsert_trigger'] }] })).toContain('give that coworker the trigger instead (coworker_triggers).')
        expect(foreman()).toContain('give that coworker the trigger instead.')
        expect(foreman()).not.toContain('coworker_triggers')
        expect(tools.trigger_create!.description).not.toContain('account tools')
    })
})

describe('the reasoning effort of a trigger (RER-2143)', () => {
    // As a model's call goes: a field the schema does not know is dropped before the tool runs.
    async function runAsModel(name: string, args: Record<string, unknown>): Promise<string> {
        const parsed = await asSchema(tools[name].inputSchema).validate!(args)
        if (!parsed.success) throw parsed.error
        return run(name, parsed.value as Record<string, unknown>)
    }
    const hook = { name: 'Effort hook', description: 'x', body: 'Answer.', model: 'claude-sonnet-5' }

    it('is saved at creation, changed by an update, read back and taken off with null', async () => {
        expect(await runAsModel('trigger_create', { ...hook, effort: 'low' })).toContain('Created trigger effort-hook (POST), effort low.')
        expect(await readTrigger(id, 'effort-hook')).toMatchObject({ model: 'claude-sonnet-5', effort: 'low' })
        expect(await runAsModel('trigger_update', { slug: 'effort-hook', effort: 'high' })).toBe('Updated trigger effort-hook; effort high')
        expect(await run('trigger_get', { slug: 'effort-hook' })).toContain('Model: claude-sonnet-5 (claude)\nEffort: high\n')
        expect(await runAsModel('trigger_update', { slug: 'effort-hook', effort: null })).toBe('Updated trigger effort-hook; no effort of its own')
        expect((await readTrigger(id, 'effort-hook')).effort).toBeNull()
    })

    it('is refused, and nothing is written, when the model does not take it', async () => {
        const before = await readTrigger(id, slug)
        expect(await runAsModel('trigger_update', { slug, body: 'Something else.', effort: 'ultra' })).toContain('claude-opus-4-8 does not take effort "ultra"')
        expect(await readTrigger(id, slug)).toEqual(before)
        expect(await runAsModel('trigger_create', { ...hook, name: 'Refused hook', effort: 'ultra' })).toContain('Nothing changed.')
        await expect(readTrigger(id, 'refused-hook')).rejects.toThrow()
    })
})
