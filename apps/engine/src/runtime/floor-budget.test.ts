import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-floor-budget-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

const { calls } = vi.hoisted(() => ({ calls: [] as Array<{ prompt: unknown; tools?: unknown[] }> }))

vi.mock('./notify.js', async importOriginal => ({ ...(await importOriginal<typeof import('./notify.js')>()), sendNotification: async () => ({ delivered: true }) }))
vi.mock('./curator.js', () => ({ runCurator: async () => {} }))

vi.mock('../agents/providers.js', async importOriginal => (await import('./__fixtures__/text-model.js')).providersWithTextModel(await importOriginal<object>(), options => void calls.push({ prompt: options.prompt, tools: options.tools }), () => 'Hello.'))

const { beforeAll, describe, expect, it } = await import('vitest')
const { mkdir } = await import('node:fs/promises')
const { migrate } = await import('../db/migrate.js')
const { agentConfigSchema } = await import('../agents/types.js')
const { writeAgentConfig } = await import('../agents/config-write.js')
const { agentDir } = await import('../config/paths.js')
const { getAgent } = await import('../agents/registry.js')
const { createSession } = await import('../db/repos/sessions.js')
const { runAgent } = await import('./loop.js')
const { ensureForeman } = await import('../agents/foreman.js')
const { FOREMAN_AGENT_ID, contextTexts, foremanBriefSchema } = await import('@rerun/contracts')

const COWORKER_BUDGET = resolve(import.meta.dirname, '__fixtures__/floor-budget.json')
// The Chief of Staff carries the brief of the hub on top: its charter and its account tools.
const FOREMAN_BUDGET = resolve(import.meta.dirname, '__fixtures__/floor-budget.foreman.json')
// What the hub sends on a turn of the web app, on a box with the Vault (apps/ui/lib/foreman/engine-brief.fixtures.test.ts).
const FOREMAN_BRIEF = resolve(import.meta.dirname, '__fixtures__/foreman-brief.web-vault.json')
// A section or a tool may grow by this much before the budget fails: the date and a few names move.
const GROWTH = 0.05
const SLACK_CHARS = 200

type Floor = { systemChars: number; toolsChars: number; sections: Record<string, number>; tools: Record<string, number> }

// What the model reads before the first word of the person: the system prompt, and whatever the engine
// attached to their message (the state of the workspace, the time).
function measure(prompt: unknown, tools: unknown[] = []): Floor {
    const messages = prompt as { role: string; content: unknown }[]
    const system = messages
        .filter(message => message.role === 'system')
        .map(message => String(message.content))
        .join('\n\n')
    // The state of the workspace is counted section by section, as when it sat in the system prompt.
    const attached = messages
        .filter(message => message.role === 'user')
        .flatMap(message => contextTexts(message.content))
        .join('\n\n')
        .replace(/<\/?workspace_state>\n?/g, '')
    const sections = Object.fromEntries([...`${system}\n\n${attached}`.matchAll(/<([a-z_]+)>\n[\s\S]*?\n<\/\1>/g)].map(match => [match[1], match[0].length]))
    const toolSizes = Object.fromEntries(
        (tools as { name: string; description?: string; inputSchema?: unknown }[]).map(tool => [tool.name, JSON.stringify({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }).length]),
    )
    return { systemChars: system.length + attached.length, toolsChars: Object.values(toolSizes).reduce((sum, chars) => sum + chars, 0), sections, tools: toolSizes }
}

const over = (now: number, budget: number | undefined) => budget === undefined || now > budget * (1 + GROWTH) + SLACK_CHARS

async function firstCallFloor(agent: Awaited<ReturnType<typeof getAgent>>, budgetFile: string): Promise<Floor> {
    calls.length = 0
    const session = await createSession(agent.id, 'hello')
    const run = await runAgent(agent, session.id, 'Hello! What can you do for me?')
    await run.settled
    const floor = measure(calls[0]!.prompt, calls[0]!.tools)
    if (process.env.UPDATE_FLOOR_BUDGET) writeFileSync(budgetFile, `${JSON.stringify(floor, null, 4)}\n`)
    return floor
}

function grownPast(floor: Floor, budgetFile: string): string[] {
    const budget = JSON.parse(readFileSync(budgetFile, 'utf8')) as Floor
    return [
        ...(over(floor.systemChars, budget.systemChars) ? [`system prompt ${budget.systemChars} → ${floor.systemChars}`] : []),
        ...(over(floor.toolsChars, budget.toolsChars) ? [`tool schemas ${budget.toolsChars} → ${floor.toolsChars}`] : []),
        ...Object.entries(floor.sections)
            .filter(([name, chars]) => over(chars, budget.sections[name]))
            .map(([name, chars]) => `section <${name}> ${budget.sections[name] ?? 'new'} → ${chars}`),
        ...Object.entries(floor.tools)
            .filter(([name, chars]) => over(chars, budget.tools[name]))
            .map(([name, chars]) => `tool ${name} ${budget.tools[name] ?? 'new'} → ${chars}`),
    ]
}

beforeAll(async () => {
    await migrate()
})

describe('the floor of a call', () => {
    let floor: Floor

    beforeAll(async () => {
        await mkdir(agentDir('flooragent'), { recursive: true })
        await writeAgentConfig('flooragent', agentConfigSchema.parse({ name: 'Scout', selfImprovement: { enabled: false } }))
        floor = await firstCallFloor(await getAgent('flooragent'), COWORKER_BUDGET)
    })

    // Every coworker pays the system prompt and the tool schemas on every call, and writes them to
    // the cache on every new session. A section or a tool that grows past its budget, or a new one,
    // is a cost to weigh: shrink it, send it on demand, or raise the budget on purpose with
    // UPDATE_FLOOR_BUDGET=1.
    it('stays within the budget of each section of the prompt and each tool', () => {
        expect(grownPast(floor, COWORKER_BUDGET)).toEqual([])
    })
})

// The Chief of Staff pays its own floor on every call too: the engine's prompt and tools, plus the
// charter and the account tools of the brief the hub sends with each message (RER-1061).
describe('the floor of a Chief of Staff call', () => {
    let floor: Floor

    beforeAll(async () => {
        await ensureForeman()
        const brief = foremanBriefSchema.parse(JSON.parse(readFileSync(FOREMAN_BRIEF, 'utf8')))
        floor = await firstCallFloor({ ...(await getAgent(FOREMAN_AGENT_ID)), brief }, FOREMAN_BUDGET)
    })

    it('stays within the budget of each section of the prompt and each tool', () => {
        expect(grownPast(floor, FOREMAN_BUDGET)).toEqual([])
    })
})
