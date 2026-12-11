import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-conversation-tool-'))
process.env.RERUN_API_KEY = ''

const { beforeAll, describe, expect, it } = await import('vitest')
const { conversationTools } = await import('./conversation.js')
const { appendMessage, listMessagesAfter } = await import('../../db/repos/messages.js')
const { saveCheckpoint } = await import('../../db/repos/checkpoints.js')
import type { RunContext } from '../../runtime/context.js'

const AGENT = 'conversation-agent'
const SESSION = 'compacted'
const SUPPORT_REPLY =
    'The 10:53:17 UTC record strongly confirms that the guest OS received a power-off signal sent by the hypervisor. It is not a normal shutdown inside the guest, an OOM or a kernel crash.'

type RunnableTool = { inputSchema: { parse: (args: unknown) => unknown }; execute: (input: unknown, options: unknown) => Promise<string> }

function runIn(sessionId: string) {
    const tools = conversationTools({ agent: { id: AGENT }, sessionId } as unknown as RunContext)
    return async (name: string, args: Record<string, unknown>): Promise<string> => {
        const tool = tools[name] as unknown as RunnableTool
        return tool.execute(tool.inputSchema.parse(args), { toolCallId: 'c', messages: [] })
    }
}

const run = runIn(SESSION)

let replyId = ''
let coveredThrough = { id: '', createdAt: '' }

// RER-1039: the reply a person pasted went into a summary that kept the gist and lost the words, and
// the coworker had no way back to them.
beforeAll(async () => {
    await appendMessage(AGENT, SESSION, { role: 'assistant', content: 'Here is the text to send to Hostinger.' })
    const reply = await appendMessage(AGENT, SESSION, { role: 'user', content: SUPPORT_REPLY }, { id: 'u1', name: 'Can' })
    replyId = reply.id
    await appendMessage(AGENT, SESSION, { role: 'assistant', content: [{ type: 'tool-call', toolCallId: 't1', toolName: 'shell_exec', input: { command: 'uptime' } }] })
    const after = await appendMessage(AGENT, SESSION, { role: 'assistant', content: 'Their reply adds nothing new.' })
    await saveCheckpoint(AGENT, SESSION, { summaryMessage: { role: 'user', content: 'Kodee confirmed the evidence.' }, throughMessageId: after.id, throughCreatedAt: after.createdAt })
    coveredThrough = { id: after.id, createdAt: after.createdAt }
    await appendMessage(AGENT, SESSION, { role: 'user', content: 'we sent it and the answer came, read the chat again' })
    await appendMessage(AGENT, 'another-conversation', { role: 'user', content: SUPPORT_REPLY })
})

describe('a conversation after its compaction', () => {
    it('no longer hands the model the words of the reply', async () => {
        const live = await listMessagesAfter(AGENT, SESSION, coveredThrough)
        expect(JSON.stringify(live)).not.toContain('power-off signal')
    })

    it('finds the compacted reply with conversation_search', async () => {
        const found = await run('conversation_search', { query: 'hypervisor power-off' })

        expect(found.split('\n')).toHaveLength(1)
        expect(found).toContain(`[${replyId}]`)
        expect(found).toContain('user (Can)')
    })

    it('reads it back word for word with conversation_read', async () => {
        const read = await run('conversation_read', { messageId: replyId })

        expect(read).toContain(SUPPORT_REPLY)
        expect(read).not.toContain('Their reply adds nothing new.')
    })

    it('adds the messages with text around it, skipping the turns of tool calls alone', async () => {
        const read = await run('conversation_read', { messageId: replyId, around: 1 })

        expect(read.split('\n\n').map(block => block.split('\n')[1])).toEqual(['Here is the text to send to Hostinger.', SUPPORT_REPLY, 'Their reply adds nothing new.'])
    })
})

describe('the reach of the conversation tools', () => {
    it('never shows another conversation of the coworker', async () => {
        const otherReply = await runIn('another-conversation')('conversation_search', { query: 'hypervisor' })
        const otherId = otherReply.match(/\[(\w+)\]/)![1]

        expect(otherId).not.toBe(replyId)
        expect(await run('conversation_read', { messageId: otherId })).toBe(`No message ${otherId} in this conversation.`)
    })

    it('finds a word inside Chinese, which is written without spaces', async () => {
        const said = '服务器在10点53分收到了虚拟机管理程序发出的关机信号'
        const message = await appendMessage(AGENT, 'chinese', { role: 'user', content: said })

        const found = await runIn('chinese')('conversation_search', { query: '关机信号' })

        expect(found).toContain(`[${message.id}]`)
        expect(found).toContain(said)
    })

    it('reaches the reply past a turn of tool calls alone', async () => {
        const session = 'busy-turn'
        const ask = await appendMessage(AGENT, session, { role: 'user', content: 'Check the logs of node par-07.' })
        for (let step = 0; step < 9; step++) {
            await appendMessage(AGENT, session, { role: 'assistant', content: [{ type: 'tool-call', toolCallId: `s${step}`, toolName: 'shell_exec', input: { command: 'uptime' } }] })
            await appendMessage(AGENT, session, { role: 'tool', content: [{ type: 'tool-result', toolCallId: `s${step}`, toolName: 'shell_exec', output: { type: 'text', value: 'up 3 days' } }] })
        }
        await appendMessage(AGENT, session, { role: 'assistant', content: 'The node rebooted at 10:53.' })

        const read = await runIn(session)('conversation_read', { messageId: ask.id, around: 1 })

        expect(read).toContain('The node rebooted at 10:53.')
    })

    it('reads FTS syntax as plain words, and says when nothing matches', async () => {
        expect(await run('conversation_search', { query: '"power-off* AND (hypervisor' })).toContain(`[${replyId}]`)
        expect(await run('conversation_search', { query: '? !' })).toBe('No message of this conversation matches.')
        expect(await run('conversation_search', { query: 'invoice' })).toBe('No message of this conversation matches.')
    })
})
