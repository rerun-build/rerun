import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { vi } from 'vitest'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-loop-reactions-'))
process.env.RERUN_API_KEY = ''
process.env.RERUN_LOG_LEVEL = 'fatal'

const { sent, model } = vi.hoisted(() => ({
    sent: [] as Array<Record<string, unknown>>,
    // `turns` plays one entry per step, `calls` keeps the last message of the user each step was sent, `tools` what it was offered.
    model: { turns: [] as unknown[][], calls: [] as string[], tools: [] as string[][] },
}))

vi.mock('./notify.js', async importOriginal => ({
    ...(await importOriginal<typeof import('./notify.js')>()),
    sendNotification: async (input: Record<string, unknown>) => {
        sent.push(input)
        return { delivered: true }
    },
}))
vi.mock('./curator-batch.js', () => ({ curateWhenDue: async () => {} }))
vi.mock('../agents/providers.js', async importOriginal => {
    const { MockLanguageModelV3 } = await import('ai/test')
    const usage = { inputTokens: { total: 3, noCache: 3, cacheRead: 0, cacheWrite: 0 }, outputTokens: { total: 2, text: 2, reasoning: 0 } }
    const mock = new MockLanguageModelV3({
        doStream: async options => {
            model.calls.push(JSON.stringify(options.prompt.filter(message => message.role === 'user').at(-1)))
            model.tools.push((options.tools ?? []).map(offered => offered.name))
            const step = model.turns.shift() ?? []
            const reason = step.some(part => (part as { type: string }).type === 'tool-call') ? { unified: 'tool-calls', raw: 'tool_use' } : { unified: 'stop', raw: 'stop' }
            const parts = [{ type: 'stream-start', warnings: [] }, ...step, { type: 'finish', finishReason: reason, usage }]
            return { stream: new ReadableStream({ start: controller => (parts.forEach(part => controller.enqueue(part as never)), controller.close()) }) }
        },
    })
    return { ...(await importOriginal<typeof import('../agents/providers.js')>()), resolveModel: () => ({ model: mock, close: async () => {} }) }
})

const { beforeAll, beforeEach, describe, expect, it } = await import('vitest')
const { mkdir } = await import('node:fs/promises')
const { buildThreadNoteMessage, COWORKER_REACTION_ID, REACT_TOOL } = await import('@rerun/contracts')
const { migrate } = await import('../db/migrate.js')
const { agentConfigSchema } = await import('../agents/types.js')
const { writeAgentConfig } = await import('../agents/config-write.js')
const { agentDir } = await import('../config/paths.js')
const { getAgent } = await import('../agents/registry.js')
const { createSession } = await import('../db/repos/sessions.js')
const { listMessages } = await import('../db/repos/messages.js')
const { messageReactions, setReaction } = await import('../db/repos/reactions.js')
const { runAgent } = await import('./loop.js')

const AGENT = 'reactingagent'
const says = (text: string) => [
    { type: 'text-start', id: '0' },
    { type: 'text-delta', id: '0', delta: text },
    { type: 'text-end', id: '0' },
]

async function send(sessionId: string, text: string) {
    const started = await runAgent(await getAgent(AGENT), sessionId, text, undefined, undefined, undefined, { source: 'chat', author: { id: 'ana', name: 'Ana' }, inApp: true })
    return started.settled
}

const messagesOf = async (sessionId: string, role: string) => (await listMessages(AGENT, sessionId)).filter(message => message.role === role)

describe('reactions in a run', () => {
    beforeAll(async () => {
        await migrate()
        await mkdir(agentDir(AGENT), { recursive: true })
        await writeAgentConfig(AGENT, agentConfigSchema.parse({ name: 'reacting', selfImprovement: { enabled: false } }))
    })

    beforeEach(() => {
        sent.length = 0
        model.turns = []
        model.calls = []
        model.tools = []
    })

    it('tells the next turn what was set since the last one, stored with it', async () => {
        const session = await createSession(AGENT, 'launch')
        model.turns = [says('Friday?'), says('Monday then.')]
        await send(session.id, 'Plan the launch')
        const [proposal] = await messagesOf(session.id, 'assistant')
        await setReaction(AGENT, session.id, proposal.id, 'ana', '👎', true)
        await send(session.id, 'So?')

        expect(model.calls[1]).toContain('👎 from Ana on your message')
        expect((await messagesOf(session.id, 'user')).at(-1)!.contentJson).toContain('👎')
    })

    it('reports the emoji of a turn that wrote nothing', async () => {
        const session = await createSession(AGENT, 'thanks')
        model.turns = [[{ type: 'tool-call', toolCallId: 'call-1', toolName: REACT_TOOL, input: JSON.stringify({ emoji: '👍' }) }], []]

        expect(await send(session.id, 'Thanks!')).toEqual({ kind: 'done' })
        await vi.waitFor(() => expect(sent.find(event => event.event === 'agent.message.completed')).toMatchObject({ message: '👍' }))
        const [asked] = await messagesOf(session.id, 'user')
        expect(await messageReactions(AGENT, asked.id)).toEqual([{ emoji: '👍', memberIds: [COWORKER_REACTION_ID] }])
    })

    it('offers no reaction on the turn a note of the coworker opened', async () => {
        const session = await createSession(AGENT, 'note')
        model.turns = [says('Hi.'), says('Noted.')]
        await send(session.id, 'Hello')
        await send(session.id, buildThreadNoteMessage({ fromSessionId: 's-1', text: 'The launch moves to Friday.' }))

        expect(model.tools.map(names => names.includes(REACT_TOOL))).toEqual([true, false])
    })
})
