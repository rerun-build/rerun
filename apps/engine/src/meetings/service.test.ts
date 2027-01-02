import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'

const dataDir = mkdtempSync(resolve(tmpdir(), 'rerun-meetings-'))
process.env.RERUN_DATA_DIR = dataDir

const { describe, expect, it, beforeAll, beforeEach, vi } = await import('vitest')
const { parseMeetingWake } = await import('@rerun/contracts')

vi.doMock('../agents/loader.js', async () => {
    const original = await vi.importActual<typeof import('../agents/loader.js')>('../agents/loader.js')
    return { ...original, agentExists: (id: string) => id === 'ava', listAgentIdsOnDisk: async () => ['ava'] }
})
vi.doMock('../agents/registry.js', () => ({ getAgent: async (id: string) => ({ id, config: { name: 'Ava Martin', enabled: true } }) }))

type Started = { botId: string; meetingId: string; url: string; name: string; onEvent: (event: unknown) => void; onExit: (stderr: string) => void }
// `gate`: holds the start of a bot, as a first install or a slow screen does.
const bot = { started: [] as Started[], acts: [] as unknown[], left: 0, running: 0, gate: null as Promise<void> | null }
vi.doMock('./bot.js', () => ({
    meetingsRunHere: () => true,
    meetBotsRunning: () => bot.running,
    startMeetBot: vi.fn(async (start: Started) => {
        bot.started.push(start)
        await bot.gate
        return { send: (act: unknown) => bot.acts.push(act), leave: () => void bot.left++ }
    }),
}))
const slots = { value: 1 as number | null | 'unknown' }
vi.doMock('./slots.js', () => ({ meetingSlots: async () => slots.value }))
const sendNotification = vi.fn(async () => ({ delivered: true }))
vi.doMock('../runtime/notify.js', () => ({ sendNotification }))
const wakes: { message: string }[] = []
vi.doMock('../runtime/headless-run.js', async () => {
    const { releaseSession } = await import('../runtime/run-control.js')
    return {
        startHeadlessRun: async (_agent: unknown, _sessionId: string, message: string, _override: unknown, _trigger: unknown, opts: { runId: string }) => {
            wakes.push({ message })
            releaseSession(opts.runId)
            return {}
        },
    }
})

const { migrate } = await import('../db/migrate.js')
const { createSession } = await import('../db/repos/sessions.js')
const { workspaceDir } = await import('../config/paths.js')
const { getMeeting, ongoingMeetings, patchMeeting } = await import('../db/repos/meetings.js')
const { meetingTools } = await import('../tools/builtin/meetings.js')
const { joinMeeting, leaveMeeting, postInMeeting, recordRecap, resumeMeetings, retryMeeting } = await import('./service.js')
import type { LoadedAgent } from '../agents/types.js'

const AVA = { id: 'ava', config: { name: 'Ava Martin' } } as unknown as LoadedAgent
const BEN = { id: 'ben', config: { name: 'Ben Ross' } } as unknown as LoadedAgent
const URL = 'https://meet.google.com/abc-defg-hij'
const INTRO = 'Bonjour, je suis Ava, une assistante IA qui prend des notes.'

const settle = () => new Promise(resolve => setTimeout(resolve, 60))
const at = () => new Date().toISOString()
const lastBot = () => bot.started[bot.started.length - 1]!

function holdBotStarts(): () => void {
    let open = () => {}
    bot.gate = new Promise<void>(done => (open = done))
    return () => {
        bot.gate = null
        open()
    }
}

beforeAll(async () => {
    await migrate()
})

beforeEach(() => {
    bot.started = []
    bot.acts = []
    bot.left = 0
    bot.running = 0
    bot.gate = null
    slots.value = 1
    wakes.length = 0
    vi.clearAllMocks()
})

async function joinNow(url = URL) {
    const session = await createSession('ava', 'Weekly')
    const result = await joinMeeting(AVA, session.id, { url, title: 'Weekly pipeline review', intro: INTRO })
    if (!result.ok) throw new Error(JSON.stringify(result))
    return result.value
}

// Each test leaves the coworker out of any call, so the next one can send it into a new one.
async function endCall(meetingId: string) {
    lastBot().onEvent({ type: 'state', at: at(), status: 'completed', reason: 'stopped' })
    await settle()
    lastBot().onExit('')
    await settle()
    const ended = await getMeeting('ava', meetingId)
    expect(ended?.state === 'ended' || ended?.state === 'failed').toBe(true)
}

describe('a coworker in a call on a Medium machine', () => {
    it('waits at the door, says what it is once in, hears its name and the chat, and sums up at the end', async () => {
        const meeting = await joinNow()
        expect(lastBot()).toMatchObject({ meetingId: meeting.id, url: URL, name: 'Ava Martin' })

        lastBot().onEvent({ type: 'state', at: at(), status: 'awaiting_admission' })
        await settle()
        expect((await getMeeting('ava', meeting.id))?.state).toBe('waiting')
        expect(sendNotification).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('Waiting to be let in') }))

        lastBot().onEvent({ type: 'state', at: at(), status: 'active' })
        await settle()
        const live = await getMeeting('ava', meeting.id)
        expect(live?.state).toBe('live')
        expect(live?.events.map(event => event.kind)).toEqual(['waiting', 'admitted', 'posted'])
        expect(bot.acts).toEqual([{ action: 'chat_send', text: INTRO }])

        lastBot().onEvent({ type: 'transcript', at: at(), speaker: 'Clément', text: 'Ava, tu peux retrouver le chiffre du Q4 ?', completed: true })
        lastBot().onEvent({ type: 'transcript', at: at(), speaker: 'Clément', text: 'brouillon', completed: false })
        await settle()
        await settle()
        expect(wakes.map(wake => parseMeetingWake(wake.message)?.reason)).toEqual(['heard'])
        expect(wakes[0]!.message).toContain('Clément said: Ava, tu peux retrouver le chiffre du Q4 ?')

        await endCall(meeting.id)
        await settle()
        expect(wakes.map(wake => parseMeetingWake(wake.message)?.reason)).toEqual(['heard', 'end'])
        const transcript = readFileSync(resolve(workspaceDir('ava'), live!.transcriptPath!), 'utf8')
        expect(transcript).toContain('**Clément**')
        expect(transcript).not.toContain('brouillon')
        expect((await recordRecap(AVA, meeting.id, { summary: 'Q4 reviewed', actions: ['Clément sends the sheet'] })).ok).toBe(true)
    })

    it('writes in the call chat only while in the call, and leaves through its bot', async () => {
        const meeting = await joinNow()
        expect(await postInMeeting(AVA, meeting.id, 'Hello')).toEqual({ ok: false, refusal: 'over' })
        lastBot().onEvent({ type: 'state', at: at(), status: 'active' })
        await settle()
        expect((await postInMeeting(AVA, meeting.id, 'Le chiffre est 1,2 M€')).ok).toBe(true)
        expect(bot.acts).toContainEqual({ action: 'chat_send', text: 'Le chiffre est 1,2 M€' })
        await leaveMeeting(AVA, meeting.id)
        expect(bot.left).toBe(1)
        await endCall(meeting.id)
    })

    it('keeps who the coworker worked for when it was sent in', async () => {
        const sentBy = async (brainPerson?: { id: string; all: boolean; boxes: 'all' }) => {
            const session = await createSession('ava', 'Weekly')
            const tools = meetingTools({ agent: AVA, sessionId: session.id, brainPerson } as never)
            const { meetingId } = (await tools.join_meeting!.execute!({ url: URL, intro: INTRO }, { toolCallId: 'x', messages: [] })) as { meetingId: string }
            const personId = (await getMeeting('ava', meetingId))?.personId
            await endCall(meetingId)
            return personId
        }
        expect(await sentBy({ id: 'member-b', all: true, boxes: 'all' })).toBe('member-b')
        expect(await sentBy()).toBeNull()
    })

    it('leaves the waiting room without a summary to write', async () => {
        const meeting = await joinNow()
        lastBot().onEvent({ type: 'state', at: at(), status: 'awaiting_admission' })
        await settle()
        await leaveMeeting(AVA, meeting.id)
        expect(bot.left).toBe(1)
        lastBot().onEvent({ type: 'state', at: at(), status: 'failed', reason: 'stopped' })
        lastBot().onExit('')
        await settle()
        expect(await getMeeting('ava', meeting.id)).toMatchObject({ state: 'ended', failure: null })
        expect(wakes).toHaveLength(0)
    })

    it('sends straight back out a bot that got in after the coworker was told to leave', async () => {
        const release = holdBotStarts()
        const session = await createSession('ava', 'Slow start')
        const joining = joinMeeting(AVA, session.id, { url: URL, intro: INTRO })
        await vi.waitFor(async () => expect((await ongoingMeetings('ava'))[0]?.botId).toBeTruthy())
        const [meeting] = await ongoingMeetings('ava')
        await leaveMeeting(AVA, meeting!.id)
        expect(await getMeeting('ava', meeting!.id)).toMatchObject({ state: 'ended' })
        release()
        expect((await joining).ok).toBe(true)
        expect(bot.left).toBe(1)
    })

    it('still asks for the summary of a call it was removed from', async () => {
        const meeting = await joinNow()
        lastBot().onEvent({ type: 'state', at: at(), status: 'active' })
        await settle()
        lastBot().onEvent({ type: 'state', at: at(), status: 'completed', reason: 'evicted' })
        await settle()
        await settle()
        expect(await getMeeting('ava', meeting.id)).toMatchObject({ state: 'failed', failure: 'removed' })
        expect(wakes.at(-1)?.message).toContain('Someone removed you from it')
        expect(wakes.at(-1)?.message).toContain('meeting_recap')
        await endCall(meeting.id)
    })

    it('tells a bot that stopped before getting in as a failure, and tries again from the card', async () => {
        const meeting = await joinNow()
        lastBot().onExit('Chromium crashed')
        await settle()
        await settle()
        expect(await getMeeting('ava', meeting.id)).toMatchObject({ state: 'failed', failure: 'unavailable' })
        expect(wakes.at(-1)?.message).toContain('could not join the call')

        const retried = await retryMeeting(AVA, meeting.id)
        expect(retried.ok && retried.value.state).toBe('joining')
        expect(bot.started).toHaveLength(2)
        await endCall(meeting.id)
    })
})

describe('the machine a call needs', () => {
    it('answers a Small machine with the size that runs calls, before any bot or meeting', async () => {
        slots.value = 0
        const session = await createSession('ava', 'Small')
        expect(await joinMeeting(AVA, session.id, { url: URL, intro: INTRO })).toEqual({ ok: false, needsMachine: 'medium' })
        expect(await joinMeeting(AVA, session.id, { url: URL, intro: INTRO, joinAt: new Date(Date.now() + 3_600_000).toISOString() })).toEqual({ ok: false, needsMachine: 'medium' })
        expect(bot.started).toHaveLength(0)
    })

    it('refuses a call past the calls the machine runs at once, and when the hub cannot say', async () => {
        const session = await createSession('ava', 'Full')
        bot.running = 1
        expect(await joinMeeting(AVA, session.id, { url: URL, intro: INTRO })).toEqual({ ok: false, refusal: 'machineBusy' })
        bot.running = 0
        slots.value = 'unknown'
        expect(await joinMeeting(AVA, session.id, { url: URL, intro: INTRO })).toEqual({ ok: false, refusal: 'unavailable' })
    })

    it('holds the last place for the bot setting out, until it is in', async () => {
        const release = holdBotStarts()
        const [avaSession, benSession] = await Promise.all([createSession('ava', 'Race'), createSession('ben', 'Race')])
        const first = joinMeeting(AVA, avaSession.id, { url: URL, intro: INTRO })
        await vi.waitFor(() => expect(bot.started).toHaveLength(1))
        expect(await joinMeeting(BEN, benSession.id, { url: 'https://meet.google.com/xyz-abcd-efg', intro: INTRO })).toEqual({ ok: false, refusal: 'machineBusy' })
        release()
        const joined = await first
        if (!joined.ok) throw new Error('not joined')
        await endCall(joined.value.id)
    })

    it('runs any number of calls on a self-hosted machine', async () => {
        slots.value = null
        bot.running = 12
        const meeting = await joinNow()
        expect(bot.started).toHaveLength(1)
        await endCall(meeting.id)
    })

    it('cancels a planned call whose machine was made Small, and says why', async () => {
        const session = await createSession('ava', 'Planned')
        const planned = await joinMeeting(AVA, session.id, { url: URL, intro: INTRO, joinAt: new Date(Date.now() + 3_600_000).toISOString() })
        if (!planned.ok) throw new Error('not planned')
        expect(bot.started).toHaveLength(0)

        slots.value = 0
        await patchMeeting('ava', planned.value.id, { joinAt: new Date(Date.now() - 1_000).toISOString() })
        await resumeMeetings()
        await settle()
        await settle()
        expect(await getMeeting('ava', planned.value.id)).toMatchObject({ state: 'failed', failure: 'cancelled' })
        expect(wakes.at(-1)?.message).toContain('Medium')
        expect(bot.started).toHaveLength(0)
    })
})

describe('a call planned for later', () => {
    it('fails at its hour while the coworker is still in another call, and says why', async () => {
        slots.value = null
        // Only the timers: the planned call's own timer fires on demand, the database keeps its clock.
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true })
        try {
            const session = await createSession('ava', 'Two calls')
            const planned = await joinMeeting(AVA, session.id, { url: 'https://meet.google.com/pln-abcd-efg', intro: INTRO, joinAt: new Date(Date.now() + 120_000).toISOString() })
            if (!planned.ok) throw new Error('not planned')
            const current = await joinNow()
            lastBot().onEvent({ type: 'state', at: at(), status: 'active' })
            await settle()

            await patchMeeting('ava', planned.value.id, { joinAt: new Date(Date.now() - 1_000).toISOString() })
            await vi.advanceTimersByTimeAsync(121_000)
            await settle()
            await settle()
            expect(await getMeeting('ava', planned.value.id)).toMatchObject({ state: 'failed', failure: 'busy' })
            expect(wakes.at(-1)?.message).toContain('already in another call')
            expect(bot.started).toHaveLength(1)
            await endCall(current.id)
        } finally {
            vi.useRealTimers()
        }
    })
})

describe('the links a coworker is given', () => {
    it.each([
        ['Zoom', 'https://us02web.zoom.us/j/831?pwd=abc', 'zoom', 'Zoom call'],
        ['Teams', 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_x%40thread.v2/0', 'teams', 'Teams call'],
        ['Teams for personal use', 'https://teams.live.com/meet/9321485538774?p=abc', 'teams', 'Teams call'],
    ])('joins a %s call through the same bot', async (_name, url, provider, title) => {
        const session = await createSession('ava', 'Links')
        const joined = await joinMeeting(AVA, session.id, { url, intro: INTRO })
        if (!joined.ok) throw new Error(JSON.stringify(joined))
        expect(joined.value).toMatchObject({ provider, title, url, state: 'joining' })
        expect(lastBot()).toMatchObject({ meetingId: joined.value.id, url, name: 'Ava Martin' })
        lastBot().onEvent({ type: 'state', at: at(), status: 'active' })
        await settle()
        expect((await getMeeting('ava', joined.value.id))?.state).toBe('live')
        await endCall(joined.value.id)
    })

    it('refuses a link that opens no call', async () => {
        const session = await createSession('ava', 'Links')
        expect(await joinMeeting(AVA, session.id, { url: 'https://example.com/call', intro: INTRO })).toEqual({ ok: false, refusal: 'invalidLink' })
    })
})
