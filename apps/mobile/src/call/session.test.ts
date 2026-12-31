import { CALL_PICK_UP_MARKER } from '@rerun/contracts'
import type { UIMessage } from 'ai'

import type { ListenerEvents } from './listener'
import type { LineEvents } from './speaker'
import { CallSession } from './session'

// The microphone and the voice are the phone's: they are replaced by fakes the test speaks through.
const mic: { events: ListenerEvents | null; restarts: number; paused: number } = { events: null, restarts: 0, paused: 0 }
type FakeLine = { held: boolean; said: string; sentences: string[]; closed: boolean; events: LineEvents; idle: boolean }
const lines: FakeLine[] = []

jest.mock('./listener', () => ({
    Listener: class {
        constructor(_lang: string, events: ListenerEvents) {
            mic.events = events
        }
        start = async () => true
        resume = () => {}
        restart = () => {
            mic.restarts += 1
        }
        pause = () => {
            mic.paused += 1
        }
        dispose = () => {}
    },
}))

jest.mock('./speaker', () => ({
    Speaker: class {
        prepare = async () => {}
        waiting = () => {}
        nextAck = () => null
        dispose = () => {}
        line(held: boolean, events: LineEvents) {
            const line = {
                held,
                said: '',
                sentences: [] as string[],
                closed: false,
                events,
                get idle() {
                    return this.sentences.length === 0
                },
                say(sentence: string) {
                    this.sentences.push(sentence)
                    this.said += ` ${sentence}`
                },
                release() {
                    this.held = false
                },
                acknowledge: () => false,
                close() {
                    this.closed = true
                },
            }
            lines.push(line)
            return line
        }
    },
}))

const hanging = new Set(['and', 'uh'])

function newCall() {
    const send = jest.fn()
    const stop = jest.fn()
    const session = new CallSession({ lang: 'en-US', hanging, acks: [] })
    session.connect({ send, stop, speech: () => null })
    return { session, send, stop }
}

const user = (text: string): UIMessage => ({ id: `u-${text}`, role: 'user', parts: [{ type: 'text', text }] })
const answer = (text: string, done = true): UIMessage => ({ id: `a-${text}`, role: 'assistant', parts: [{ type: 'text', text, state: done ? 'done' : 'streaming' }] })

// The coworker answers `text` to what was sent last, out loud, to the end.
function answers(session: CallSession, sent: string, text: string) {
    session.onStream([user(sent), answer(text)], true, undefined)
    session.onStream([user(sent), answer(text)], false, undefined)
    const line = lines.at(-1)!
    line.events.onSaying(line.sentences[0] ?? text)
    line.sentences.length = 0
    line.events.onIdle()
}

async function pickedUp() {
    const call = newCall()
    await call.session.start()
    answers(call.session, CALL_PICK_UP_MARKER, 'Hello?')
    return call
}

beforeEach(() => {
    jest.useFakeTimers()
    lines.length = 0
    mic.restarts = 0
    mic.paused = 0
})

afterEach(() => {
    jest.useRealTimers()
})

describe('a call', () => {
    it('picks up before the caller says anything, then listens', async () => {
        const { session, send } = newCall()
        await session.start()
        expect(send).toHaveBeenCalledWith(CALL_PICK_UP_MARKER)
        expect(session.getSnapshot().phase).toBe('ringing')
        answers(session, CALL_PICK_UP_MARKER, 'Hello?')
        expect(session.getSnapshot().pickedUpAt).not.toBeNull()
        expect(session.getSnapshot().phase).toBe('listening')
    })

    it('goes on in a conversation without reading out what was already answered there', async () => {
        const { session } = newCall()
        const past = [{ ...user(CALL_PICK_UP_MARKER), id: 'past-cue' }, { ...answer('Hi, Scout here.'), id: 'past-answer' }]
        session.onStream(past, false, undefined)
        await session.start()
        session.onStream(past, true, undefined)
        session.onStream([...past, user(CALL_PICK_UP_MARKER)], true, undefined)
        expect(lines.at(-1)!.sentences).toEqual([])

        session.onStream([...past, user(CALL_PICK_UP_MARKER), answer('Hello again.')], true, undefined)
        expect(lines.at(-1)!.sentences).toEqual(['Hello again.'])
    })

    it('is not picked up when the coworker could not answer', async () => {
        const { session } = newCall()
        await session.start()
        session.onStream([user(CALL_PICK_UP_MARKER)], true, undefined)
        session.onStream([user(CALL_PICK_UP_MARKER)], false, new Error('Coworker not configured or not found'))
        expect(session.getSnapshot()).toMatchObject({ pickedUpAt: null, problem: 'sendFailed', phase: 'listening' })
    })

    it('sends a question once the caller has been silent a short while', async () => {
        const { session, send } = await pickedUp()
        mic.events!.onTranscript('What is on my calendar?')
        jest.advanceTimersByTime(400)
        expect(send).toHaveBeenCalledTimes(1)
        jest.advanceTimersByTime(400)
        expect(send).toHaveBeenCalledTimes(2)
        expect(send).toHaveBeenLastCalledWith('What is on my calendar?')
        expect(lines.at(-1)!.held).toBe(false)
        expect(session.getSnapshot().phase).toBe('thinking')
    })

    it('never ends a turn on a single word', async () => {
        const { session, send } = await pickedUp()
        mic.events!.onTranscript('Hmm')
        jest.advanceTimersByTime(5000)
        expect(send).toHaveBeenCalledTimes(1)
        expect(session.getSnapshot().phase).toBe('listening')
    })

    it('waits on a sentence left hanging', async () => {
        const { send } = await pickedUp()
        mic.events!.onTranscript('Send the report to Sarah and')
        jest.advanceTimersByTime(2000)
        expect(send).toHaveBeenCalledTimes(1)
        jest.advanceTimersByTime(300)
        expect(send).toHaveBeenLastCalledWith('Send the report to Sarah and')
    })

    it('asks early, keeps the answer silent, and plays it once the caller is really done', async () => {
        const { session, send } = await pickedUp()
        mic.events!.onTranscript('Send the report to Sarah')
        jest.advanceTimersByTime(500)
        expect(send).toHaveBeenLastCalledWith('Send the report to Sarah')
        const early = lines.at(-1)!
        expect(early.held).toBe(true)
        expect(session.getSnapshot().phase).toBe('listening')
        jest.advanceTimersByTime(800)
        expect(early.held).toBe(false)
        expect(send).toHaveBeenCalledTimes(2)
        expect(session.getSnapshot().phase).toBe('thinking')
    })

    it('drops the early answer when the caller goes on talking, and asks again at the end', async () => {
        const { send, stop } = await pickedUp()
        mic.events!.onTranscript('Send the report to Sarah')
        jest.advanceTimersByTime(500)
        const early = lines.at(-1)!
        mic.events!.onTranscript('Send the report to Sarah and Paul')
        expect(early.closed).toBe(true)
        expect(stop).toHaveBeenCalledTimes(1)
        jest.advanceTimersByTime(1400)
        expect(send).toHaveBeenLastCalledWith('Send the report to Sarah and Paul')
    })

    it('keeps the early answer when iOS only adds a full stop to what it heard', async () => {
        const { session, send, stop } = await pickedUp()
        mic.events!.onTranscript('Send the report to Sarah')
        jest.advanceTimersByTime(500)
        const early = lines.at(-1)!
        mic.events!.onTranscript('Send the report to Sarah.')
        jest.advanceTimersByTime(1400)
        expect(send).toHaveBeenCalledTimes(2)
        expect(stop).not.toHaveBeenCalled()
        expect(early.held).toBe(false)
        expect(session.getSnapshot().phase).toBe('thinking')
    })

    it('counts a sentence sent early, dropped and sent again as one turn', async () => {
        const { session } = await pickedUp()
        mic.events!.onTranscript('Send the report to Sarah')
        jest.advanceTimersByTime(500)
        mic.events!.onTranscript('Send the report to Sarah and Paul')
        jest.advanceTimersByTime(1400)
        expect(session.summary().turns).toBe(1)
    })

    it('stops talking when the caller cuts in, not on its own voice coming back', async () => {
        const { session, stop } = await pickedUp()
        mic.events!.onTranscript('What did Sarah say?')
        jest.advanceTimersByTime(800)
        const sent = 'What did Sarah say?'
        session.onStream([user(sent), answer('Sarah answered this morning. The price works.', false)], true, undefined)
        const line = lines.at(-1)!
        line.events.onSaying('Sarah answered this morning.')
        mic.events!.onTranscript('Sarah answered this morning')
        expect(stop).not.toHaveBeenCalled()
        mic.events!.onTranscript('Wait, the other Sarah')
        expect(stop).toHaveBeenCalledTimes(1)
        expect(line.closed).toBe(true)
        expect(session.getSnapshot().phase).toBe('listening')
        expect(session.getSnapshot().heard).toBe('Wait, the other Sarah')
    })

    it('stops listening while muted', async () => {
        const { session, send } = await pickedUp()
        session.setMuted(true)
        expect(mic.paused).toBe(1)
        mic.events!.onTranscript('Send the report to Sarah')
        jest.advanceTimersByTime(3000)
        expect(send).toHaveBeenCalledTimes(1)
    })

    it('counts its turns and the wait the caller felt', async () => {
        const { session } = await pickedUp()
        mic.events!.onTranscript('What is on my calendar?')
        jest.advanceTimersByTime(800)
        jest.advanceTimersByTime(400)
        answers(session, 'What is on my calendar?', 'Two meetings.')
        expect(session.summary()).toMatchObject({ turns: 1, medianReplyMs: expect.any(Number) })
    })
})
