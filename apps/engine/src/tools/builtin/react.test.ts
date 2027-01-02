import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-react-tool-'))
process.env.RERUN_API_KEY = ''

const { beforeEach, describe, expect, it } = await import('vitest')
const { COWORKER_REACTION_ID, REACT_TOOL } = await import('@rerun/contracts')
const { reactTools } = await import('./react.js')
const { appendMessage } = await import('../../db/repos/messages.js')
const { messageReactions } = await import('../../db/repos/reactions.js')
const { mayReact } = await import('../../runtime/context.js')
import type { RunContext } from '../../runtime/context.js'

const AGENT = 'react-agent'
const SESSION = 'chat'

const noted: string[] = []
const toolsOf = (extra: Partial<RunContext> = {}) => reactTools({ agent: { id: AGENT, config: {} }, sessionId: SESSION, noteReaction: (emoji: string) => void noted.push(emoji), ...extra } as unknown as RunContext)
const react = async (input: { emoji: string; messageId?: string }, extra?: Partial<RunContext>) => toolsOf(extra)[REACT_TOOL]!.execute!(input, { toolCallId: 'c', messages: [] })
const say = (role: 'user' | 'assistant', text: string, session = SESSION) => appendMessage(AGENT, session, { role, content: text })

beforeEach(() => {
    noted.length = 0
})

describe('react_to_message', () => {
    it('sets the emoji on the message being answered, once it is stored', async () => {
        await say('user', 'First')
        let stored: { id: string } | undefined
        const userTurnStored = new Promise(done => setTimeout(done, 20)).then(async () => (stored = await say('user', 'Thanks!')))
        await react({ emoji: '👍' }, { userTurnStored })
        expect(await messageReactions(AGENT, stored!.id)).toEqual([{ emoji: '👍', memberIds: [COWORKER_REACTION_ID] }])
        expect(noted).toEqual(['👍'])
    })

    it('sets it on the earlier message it is given', async () => {
        const earlier = await say('user', 'We signed!')
        await say('user', 'Anyway')
        await react({ emoji: '🎉', messageId: earlier.id })
        expect(await messageReactions(AGENT, earlier.id)).toEqual([{ emoji: '🎉', memberIds: [COWORKER_REACTION_ID] }])
    })

    it('refuses words, its own message, a message of another conversation and a call', async () => {
        const own = await say('assistant', 'Done')
        const elsewhere = await say('user', 'Hi', 'another')
        await expect(react({ emoji: 'ok' })).rejects.toThrow('exactly one emoji')
        await expect(react({ emoji: '👍', messageId: own.id })).rejects.toThrow('No message of the user')
        await expect(react({ emoji: '👍', messageId: elsewhere.id })).rejects.toThrow('No message of the user')
        await expect(react({ emoji: '👍' }, { onCall: true })).rejects.toThrow('on a call')
        expect(noted).toEqual([])
    })

    it('is offered only where someone writes in the chat of Rerun, and never to a delegate', () => {
        expect(Object.keys(toolsOf())).toEqual([REACT_TOOL])
        expect(toolsOf({ noteReaction: undefined })).toEqual({})
        expect(toolsOf({ agent: { id: AGENT, config: { ephemeral: true } } as unknown as RunContext['agent'] })).toEqual({})
        expect(mayReact({ source: 'chat', inApp: true })).toBe(true)
        expect(mayReact({ source: 'chat' })).toBe(false)
        expect(mayReact({ source: 'trigger', slug: 'slack', name: 'Slack' })).toBe(false)
        expect(mayReact({ source: 'chat', inApp: true, calledBy: { id: 'a', name: 'A', waiting: true, chain: ['a'], reply: false } })).toBe(false)
    })
})
