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

vi.mock('../agents/providers.js', async importOriginal => {
    const actual = await importOriginal<typeof import('../agents/providers.js')>()
    const { MockLanguageModelV3 } = await import('ai/test')
    const usage = { inputTokens: { total: 3, noCache: 3, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 2, text: 2, reasoning: 0 } }
    return {
        ...actual,
        resolveModel: () => ({
            model: new MockLanguageModelV3({
                doStream: async options => {
                    calls.push({ prompt: options.prompt, tools: options.tools })
                    const parts = [
                        { type: 'stream-start', warnings: [] },
                        { type: 'text-start', id: '0' },
                        { type: 'text-delta', id: '0', delta: 'Hello.' },
                        { type: 'text-end', id: '0' },
                        { type: 'finish', finishReason: { unified: 'stop', raw: 'stop' }, usage },
                    ]
                    return { stream: new ReadableStream({ start: controller => (parts.forEach(part => controller.enqueue(part as never)), controller.close()) }) }
                },
            }),
            close: async () => {},
            quickReplies: () => [],
        }),
    }
})

const { beforeAll, describe, expect, it } = await import('vitest')
const { mkdir } = await import('node:fs/promises')
const { migrate } = await import('../db/migrate.js')
const { agentConfigSchema } = await import('../agents/types.js')
const { writeAgentConfig } = await import('../agents/config-write.js')
const { agentDir } = await import('../config/paths.js')
const { getAgent } = await import('../agents/registry.js')
const { createSession } = await import('../db/repos/sessions.js')
const { runAgent } = await import('./loop.js')
const { contextTexts } = await import('@rerun/contracts')

const SNAPSHOT = resolve(import.meta.dirname, '__fixtures__/floor-budget.json')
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

describe('the floor of a call', () => {
    let floor: Floor

    beforeAll(async () => {
        await migrate()
        await mkdir(agentDir('flooragent'), { recursive: true })
        await writeAgentConfig('flooragent', agentConfigSchema.parse({ name: 'Scout', selfImprovement: { enabled: false } }))
        const session = await createSession('flooragent', 'hello')
        const run = await runAgent(await getAgent('flooragent'), session.id, 'Hello! What can you do for me?')
        await run.settled
        floor = measure(calls[0]!.prompt, calls[0]!.tools)
        if (process.env.UPDATE_FLOOR_BUDGET) writeFileSync(SNAPSHOT, `${JSON.stringify(floor, null, 4)}\n`)
    })

    // Every coworker pays the system prompt and the tool schemas on every call, and writes them to
    // the cache on every new session. A section or a tool that grows past its budget, or a new one,
    // is a cost to weigh: shrink it, send it on demand, or raise the budget on purpose with
    // UPDATE_FLOOR_BUDGET=1.
    it('stays within the budget of each section of the prompt and each tool', () => {
        const budget = JSON.parse(readFileSync(SNAPSHOT, 'utf8')) as Floor
        const grown = [
            ...(over(floor.systemChars, budget.systemChars) ? [`system prompt ${budget.systemChars} → ${floor.systemChars}`] : []),
            ...(over(floor.toolsChars, budget.toolsChars) ? [`tool schemas ${budget.toolsChars} → ${floor.toolsChars}`] : []),
            ...Object.entries(floor.sections)
                .filter(([name, chars]) => over(chars, budget.sections[name]))
                .map(([name, chars]) => `section <${name}> ${budget.sections[name] ?? 'new'} → ${chars}`),
            ...Object.entries(floor.tools)
                .filter(([name, chars]) => over(chars, budget.tools[name]))
                .map(([name, chars]) => `tool ${name} ${budget.tools[name] ?? 'new'} → ${chars}`),
        ]
        expect(grown).toEqual([])
    })
})
