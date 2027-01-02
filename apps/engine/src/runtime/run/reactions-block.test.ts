import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

process.env.RERUN_DATA_DIR = mkdtempSync(resolve(tmpdir(), 'rerun-reactions-block-'))
process.env.RERUN_API_KEY = ''

const { afterEach, beforeEach, describe, expect, it, vi } = await import('vitest')
const { buildThreadNoteMessage, COWORKER_REACTION_ID } = await import('@rerun/contracts')
const { reactionsBlock } = await import('./reactions-block.js')
const { turnContext, userTurn } = await import('./turn-message.js')
const { appendMessage } = await import('../../db/repos/messages.js')
const { touchMember } = await import('../../db/repos/members.js')
const { setReaction } = await import('../../db/repos/reactions.js')

const AGENT = 'reactions-agent'
const ana = { id: 'ana', name: 'Ana' }

let session = ''
let minute = 0
const later = () => vi.setSystemTime(new Date(Date.UTC(2027, 0, 2, 10, ++minute)))

const ask = (text: string) => {
    later()
    return appendMessage(AGENT, session, userTurn(text, turnContext({ recall: '', stateUpdate: '', shared: false, author: ana, memberInstructions: '', trigger: { source: 'chat' }, timezone: null, userText: text, coworker: true })), ana)
}
const answer = (content: string) => {
    later()
    return appendMessage(AGENT, session, { role: 'assistant', content })
}
const react = (messageId: string, emoji: string, memberId = ana.id, reacted = true) => {
    later()
    return setReaction(AGENT, session, messageId, memberId, emoji, reacted)
}

beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    minute = 0
    session = `s-${Math.random()}`
    later()
    await touchMember(ana)
})

afterEach(() => {
    vi.useRealTimers()
})

describe('reactionsBlock', () => {
    it('says nothing when nobody reacted', async () => {
        await ask('Hello')
        await answer('Hi')
        expect(await reactionsBlock(AGENT, session, ana)).toBe('')
    })

    it('tells who set which emoji on which message, oldest first', async () => {
        const question = await ask('Can you plan the launch?')
        const proposal = await answer('I would move the launch to **Friday**.')
        await react(proposal.id, '👎')
        await react(question.id, '🔥')
        await react(proposal.id, '👍', 'someone')
        const lines = (await reactionsBlock(AGENT, session, ana)).split('\n').slice(1)
        expect(lines).toEqual(['- 👎 from Ana on your message "I would move the launch to Friday."', '- 🔥 from Ana on their own message "Can you plan the launch?"', '- 👍 from a member of the workspace on your message "I would move the launch to Friday."'])
    })

    it('tells each reaction once, on the turn that follows it', async () => {
        await ask('Plan it')
        const proposal = await answer('Friday?')
        await react(proposal.id, '👎')
        expect(await reactionsBlock(AGENT, session, ana)).toContain('👎')
        await ask('So?')
        expect(await reactionsBlock(AGENT, session, ana)).toBe('')
    })

    it('tells them again when the turn that told them is sent again', async () => {
        await ask('Plan it')
        const proposal = await answer('Friday?')
        await react(proposal.id, '👎')
        const unanswered = await ask('So?')
        expect(await reactionsBlock(AGENT, session, ana, unanswered.id)).toContain('👎')
    })

    it('keeps them for the next turn when a card a person opened comes in between', async () => {
        await ask('Plan it')
        const proposal = await answer('Friday?')
        await react(proposal.id, '👎')
        later()
        await appendMessage(AGENT, session, { role: 'user', content: [{ type: 'text', text: 'Join my call' }] }, ana)
        expect(await reactionsBlock(AGENT, session, ana)).toContain('👎')
    })

    it('leaves out the emojis of the coworker and the ones taken back', async () => {
        const question = await ask('Plan it')
        const proposal = await answer('Friday?')
        await react(question.id, '👍', COWORKER_REACTION_ID)
        await react(proposal.id, '👎')
        await react(proposal.id, '👎', ana.id, false)
        expect(await reactionsBlock(AGENT, session, ana)).toBe('')
    })

    it('names a note the coworker posted from another conversation as its own', async () => {
        const note = await ask(buildThreadNoteMessage({ fromSessionId: 's-1', text: 'The launch moves to Friday.' }))
        await react(note.id, '👎')
        expect((await reactionsBlock(AGENT, session, ana)).split('\n').at(-1)).toBe('- 👎 from Ana on your message "The launch moves to Friday."')
    })

    it('cuts a long message short', async () => {
        await ask('Plan it')
        const proposal = await answer('word '.repeat(200))
        await react(proposal.id, '👍')
        const line = (await reactionsBlock(AGENT, session, ana)).split('\n').at(-1)!
        expect(line.length).toBeLessThan(170)
        expect(line).toContain('…')
    })
})
