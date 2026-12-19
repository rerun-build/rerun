import { mkdtempSync, readFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

// The whole text of each prompt, written to a file a person can read: a change to the wording shows
// in the diff of that file, and a refactor of how the prompt is assembled must leave every file as it is.
const dataDir = mkdtempSync(resolve(tmpdir(), 'rerun-prompt-snapshot-'))
process.env.RERUN_DATA_DIR = dataDir
process.env.RERUN_API_KEY = ''

const inputs = vi.hoisted(() => ({
    failing: false,
    paidData: true,
    computers: null as string | null,
    noComputerLinked: false,
}))

function failWhenAsked(store: string): void {
    if (inputs.failing) throw new Error(`${store} unavailable`)
}

vi.mock('../paid-data/price.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../paid-data/price.js')>()),
    paidDataOffered: async () => {
        failWhenAsked('paid data')
        return inputs.paidData
    },
}))
vi.mock('../desktop/session.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../desktop/session.js')>()),
    desktopAvailable: () => true,
    computerAvailable: () => true,
}))
vi.mock('./remote-computers-note.js', async importOriginal => ({
    ...(await importOriginal<typeof import('./remote-computers-note.js')>()),
    remoteComputersNote: async (enabled: boolean) => (enabled ? inputs.computers : null),
    noComputerLinked: async (enabled: boolean) => enabled && inputs.noComputerLinked,
}))
vi.mock('../skills/index.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../skills/index.js')>()),
    buildSkillIndex: async (agentId: string) => {
        failWhenAsked('skills')
        return `- weekly-report: how the weekly report of ${agentId} is built`
    },
}))
vi.mock('../schedules/index.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../schedules/index.js')>()),
    buildScheduleIndex: async (agentId: string) => {
        failWhenAsked('schedules')
        return `- daily-digest of ${agentId}: every day at 09:00`
    },
}))
vi.mock('../triggers/index.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../triggers/index.js')>()),
    buildTriggerIndex: async (agentId: string) => {
        failWhenAsked('triggers')
        return `- stripe-webhook of ${agentId}: POST /t/abc`
    },
}))
vi.mock('../memory/index.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../memory/index.js')>()),
    buildMemoryIndex: async (agentId: string) => {
        failWhenAsked('memory')
        return `- (preference) ${agentId} writes in bullet points`
    },
}))
vi.mock('../tools/mcp-index.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../tools/mcp-index.js')>()),
    buildMcpIndex: async (agent: { id: string }, provider?: string, heldBack?: unknown[]) => {
        failWhenAsked('mcp')
        return `- notion (http): authenticated (OAuth), for ${agent.id} on ${provider}, ${heldBack?.length ?? 0} held back`
    },
}))
vi.mock('../db/agentDb.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../db/agentDb.js')>()),
    readAgentDbSchema: async (agentId: string) => {
        failWhenAsked('agent database')
        return `leads(id INTEGER PRIMARY KEY, name TEXT) of ${agentId}`
    },
}))
vi.mock('../db/sharedDb.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../db/sharedDb.js')>()),
    readSharedDbSchema: async (options: { maxTables?: number; maxChars?: number } = {}) => {
        failWhenAsked('shared database')
        return `invoices(id INTEGER PRIMARY KEY, total REAL), read with at most ${options.maxTables} tables and ${options.maxChars} characters`
    },
}))
vi.mock('../brain/prompt.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../brain/prompt.js')>()),
    buildBrainSection: async (calledByCoworker = false, agentId: string | null = null) => {
        failWhenAsked('brain')
        return `The company brain as ${agentId ?? 'the workspace'} reads it${calledByCoworker ? ', called by a coworker' : ''}.`
    },
    buildForemanBrainSection: async () => {
        failWhenAsked('brain')
        return 'The company brain as the Chief of Staff reviews it.'
    },
}))
vi.mock('../db/repos/members.js', async importOriginal => ({
    ...(await importOriginal<typeof import('../db/repos/members.js')>()),
    listMembers: async () => {
        failWhenAsked('members')
        return [
            { id: 'u-ana', name: 'Ana', timezone: 'Europe/Paris', instructions: 'Never call me by my first name.', firstSeenAt: '2026-11-01T08:00:00.000Z', lastSeenAt: '2026-12-06T08:00:00.000Z' },
            { id: 'u-bo', name: 'Bo', timezone: null, instructions: null, firstSeenAt: '2026-11-02T08:00:00.000Z', lastSeenAt: '2026-12-05T08:00:00.000Z' },
        ]
    },
}))

const { afterAll, beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { FOREMAN_AGENT_ID, agentConfigSchema, foremanBriefSchema } = await import('@rerun/contracts')
const { buildSystemPrompt } = await import('./systemPrompt.js')
type LoadedAgent = import('./types.js').LoadedAgent
type RunTrigger = import('../runtime/context.js').RunTrigger
type HeldBack = import('./systemPrompt.js').HeldBack

const LINKED_COMPUTERS = 'People linked these computers of their own to the workspace.\n- #studio-pc (Studio PC): online; asks before each new program'

const HELD_BACK: HeldBack = {
    mcp: [],
    tools: [{ name: 'paidData', description: 'Buy live data.', tools: [{ name: 'request_spend', description: 'Ask to approve a spend.', inputSchema: { type: 'object' } }] }],
}

function coworker(config: Record<string, unknown>, extra: Partial<LoadedAgent> = {}): LoadedAgent {
    const parsed = agentConfigSchema.parse({ name: 'Scout', provider: 'rerun', ...config })
    return {
        id: 'snapshot-coworker',
        config: parsed,
        soul: 'You find leads for a chain of bakeries.',
        install: '',
        env: {},
        resolved: { connection: null, provider: 'rerun', model: 'rerun-max' },
        ...extra,
    }
}

function chiefOfStaff(config: Record<string, unknown> = {}): LoadedAgent {
    return {
        id: FOREMAN_AGENT_ID,
        config: agentConfigSchema.parse({ name: 'foreman', kind: 'foreman', provider: 'rerun', timezone: 'Europe/Paris', ...config }),
        soul: 'The soul on disk, under the charter.',
        install: '',
        env: { NOTION_TOKEN: 'cos-value' },
        resolved: { connection: null, provider: 'rerun', model: 'rerun-max' },
        brief: foremanBriefSchema.parse({ instructions: 'You are the Chief of Staff. Charter from the hub.' }),
    }
}

// The brief the hub sends on a turn of the web app, with its groups of tools on demand.
const WEB_BRIEF = foremanBriefSchema.parse(JSON.parse(readFileSync(resolve(import.meta.dirname, '../runtime/__fixtures__/foreman-brief.web-vault.json'), 'utf8')))

function heldBackOf(brief: typeof WEB_BRIEF): HeldBack {
    const specs = new Map(brief.tools.map(spec => [spec.name, spec]))
    return { mcp: [], tools: (brief.toolsOnDemand ?? []).map(group => ({ name: group.name, description: group.description, tools: group.tools.map(name => ({ name, description: specs.get(name)?.description ?? '', inputSchema: specs.get(name)?.inputSchema })) })) }
}

const CHECKIN: RunTrigger = { source: 'checkin', slug: 'pulse', name: 'Daily pulse', reason: 'pulse' }

async function promptText(...args: Parameters<typeof buildSystemPrompt>): Promise<string> {
    const { stable, volatile } = await buildSystemPrompt(...args)
    const text = `${stable}\n\n----- volatile -----\n\n${volatile}\n`
    return text.replaceAll(realpathSync(dataDir), '<data-dir>').replaceAll(dataDir, '<data-dir>')
}

const file = (name: string) => `./__snapshots__/system-prompt/${name}.txt`

beforeAll(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-07T09:30:00.000Z'))
})

afterAll(() => {
    vi.useRealTimers()
})

beforeEach(() => {
    inputs.failing = false
    inputs.paidData = true
    inputs.computers = null
    inputs.noComputerLinked = false
})

describe('the system prompt of a coworker', () => {
    it('in a chat, with its tools, a computer, paid data and linked computers', async () => {
        inputs.computers = LINKED_COMPUTERS
        const agent = coworker({ language: 'fr', timezone: 'Europe/Paris', verbosity: 'concise' }, { env: { FASTMOSS_API_KEY: 'own-value', STRIPE_KEY: '' } })
        await expect(await promptText(agent, { source: 'chat', teamRequests: true }, undefined, undefined, Promise.resolve(HELD_BACK))).toMatchFileSnapshot(file('coworker-chat'))
    })

    it('on a CLI runtime, in a scheduled run, with a setup pending and spend allowed without asking', async () => {
        const agent = coworker(
            { provider: 'claude', verbosity: 'detailed', paidDataAlwaysAllow: true, selfImprovement: { enabled: false }, setup: { required: true, completedAt: null } },
            { install: '1. Connect Gmail.', resolved: { connection: null, provider: 'claude', model: 'claude-opus-5-5' } },
        )
        await expect(await promptText(agent, { source: 'schedule', slug: 'daily-digest', name: 'Daily digest' })).toMatchFileSnapshot(file('coworker-cli-schedule'))
    })

    it('on Codex, offered to link a computer, without approvals, cards nor hub', async () => {
        inputs.noComputerLinked = true
        const agent = coworker({ provider: 'codex', tools: { requestApproval: false, cards: false, hub: false, sharedDb: false } }, { resolved: { connection: null, provider: 'codex', model: 'gpt-6-sol' } })
        await expect(await promptText(agent, { source: 'chat' })).toMatchFileSnapshot(file('coworker-codex-chat'))
    })

    it('as a sub-coworker another coworker waits on', async () => {
        const agent = coworker({ ephemeral: true })
        const trigger: RunTrigger = { source: 'chat', calledBy: { id: 'planner', name: 'Planner', waiting: true, chain: [], reply: false } }
        await expect(await promptText(agent, trigger)).toMatchFileSnapshot(file('sub-coworker-called'))
    })

    it('when every store it reads fails', async () => {
        inputs.failing = true
        inputs.computers = LINKED_COMPUTERS
        const heldBack = Promise.reject(new Error('tools unavailable'))
        await expect(await promptText(coworker({}), { source: 'chat', teamRequests: true }, undefined, undefined, heldBack)).toMatchFileSnapshot(file('coworker-sources-failing'))
    })
})

describe('the system prompt of the Chief of Staff', () => {
    it('in a chat with a member', async () => {
        inputs.computers = LINKED_COMPUTERS
        await expect(await promptText(chiefOfStaff(), { source: 'chat', teamRequests: true }, undefined, undefined, Promise.resolve(HELD_BACK))).toMatchFileSnapshot(file('chief-of-staff-chat'))
    })

    it('in a chat with a member, with the brief the hub sends and its groups of tools on demand', async () => {
        await expect(await promptText({ ...chiefOfStaff(), brief: WEB_BRIEF }, { source: 'chat', teamRequests: true }, undefined, undefined, Promise.resolve(heldBackOf(WEB_BRIEF)))).toMatchFileSnapshot(file('chief-of-staff-chat-groups'))
    })

    it('called by a coworker', async () => {
        const trigger: RunTrigger = { source: 'chat', calledBy: { id: 'snapshot-coworker', name: 'Scout', waiting: true, chain: [], reply: false } }
        await expect(await promptText(chiefOfStaff(), trigger)).toMatchFileSnapshot(file('chief-of-staff-called'))
    })

    it('when every store it reads fails', async () => {
        inputs.failing = true
        const heldBack = Promise.reject(new Error('tools unavailable'))
        await expect(await promptText(chiefOfStaff(), { source: 'chat' }, undefined, undefined, heldBack)).toMatchFileSnapshot(file('chief-of-staff-sources-failing'))
    })
})

describe('the system prompt of a check-in', () => {
    it('on a CLI runtime, with the instructions of the members', async () => {
        const agent = { ...chiefOfStaff({ provider: 'claude' }), resolved: { connection: null, provider: 'claude' as const, model: 'claude-opus-5-5' } }
        const prompt = await promptText(agent, CHECKIN)
        expect(prompt).not.toContain('skill_propose')
        await expect(prompt).toMatchFileSnapshot(file('check-in'))
    })

    it('when every store it reads fails', async () => {
        inputs.failing = true
        await expect(await promptText(chiefOfStaff(), CHECKIN)).toMatchFileSnapshot(file('check-in-sources-failing'))
    })
})
