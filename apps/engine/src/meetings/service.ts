import { rm } from 'node:fs/promises'
import { isMeetingOngoing, JOINABLE_MEETING_PROVIDERS, MEETING_MACHINE_SIZE, meetingProviderOf, type Meeting, type MeetingFailure, type MeetingRecap } from '@rerun/contracts'
import { listAgentIdsOnDisk } from '../agents/loader.js'
import { meetScreensRoot } from '../config/paths.js'
import { getAgent } from '../agents/registry.js'
import type { LoadedAgent } from '../agents/types.js'
import { appendMeetingEvent, deleteMeeting, getMeeting, insertMeeting, meetingView, ongoingMeetings, patchMeeting, type MeetingRow } from '../db/repos/meetings.js'
import { newId } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { sendNotification } from '../runtime/notify.js'
import { applyUpdate } from './apply.js'
import { meetBotsRunning, startMeetBot, type MeetBotHandle } from './bot.js'
import { updateOf, type MeetingUpdate } from './events.js'
import { meetingSlots } from './slots.js'
import { appendTranscript, startTranscript, transcriptPathOf } from './transcript.js'
import { wakeOnEnd, wakeOnHeard, type MeetingWakeDeps } from './wake.js'

export type MeetingRefusal = 'invalidLink' | 'unsupported' | 'unavailable' | 'notFound' | 'busy' | 'machineBusy' | 'over' | 'notEnded'

export type MeetingOutcome<T> = { ok: true; value: T } | { ok: false; refusal: MeetingRefusal } | { ok: false; needsMachine: typeof MEETING_MACHINE_SIZE }

const now = () => new Date().toISOString()

// The name people see in the call, on the coworker's tile and in the chat of the call.
const shownName = (agent: LoadedAgent) => agent.config.displayName?.trim() || agent.config.name

const PROVIDER_TITLE = { meet: 'Google Meet call', zoom: 'Zoom call', teams: 'Teams call' } as const

// A start this close, or already past (an invitation read after the call began), is joined at once.
const JOIN_NOW_MARGIN_MS = 60_000
// A call planned while the engine was down is still joined this long after its start.
const LATE_JOIN_MS = 30 * 60_000

const plannedFor = (joinAt: string | undefined): string | null => (joinAt && Date.parse(joinAt) > Date.now() + JOIN_NOW_MARGIN_MS ? joinAt : null)

// A call planned for later keeps the coworker free until its hour.
const occupies = (meeting: MeetingRow): boolean => !(meeting.state === 'joining' && meeting.joinAt !== null && Date.parse(meeting.joinAt) > Date.now())

const bots = new Map<string, MeetBotHandle>()
const planned = new Map<string, NodeJS.Timeout>()
// Bots on their way into a call, not yet counted by `meetBotsRunning` (installing, opening a screen).
let settingOut = 0

// Runs `go` when this machine may sit in one more call, the hub deciding from its size, and holds that
// place until `go` is done: two coworkers setting out at once never both take the last one.
async function withRoomForACall<T>(go: () => Promise<MeetingOutcome<T>>): Promise<MeetingOutcome<T>> {
    const slots = await meetingSlots()
    if (slots === 'unknown') return { ok: false, refusal: 'unavailable' }
    if (slots === 0) return { ok: false, needsMachine: MEETING_MACHINE_SIZE }
    if (slots !== null && meetBotsRunning() + settingOut >= slots) return { ok: false, refusal: 'machineBusy' }
    settingOut++
    try {
        return await go()
    } finally {
        settingOut--
    }
}

// Another call of the coworker it sits in, or is on its way to.
const inAnotherCall = async (agentId: string, meetingId?: string): Promise<boolean> => (await ongoingMeetings(agentId)).some(meeting => meeting.id !== meetingId && occupies(meeting))

// Sends the coworker into a call, now or at `joinAt`. One call at a time for a coworker, and as many on
// the machine as its size allows.
export async function joinMeeting(agent: LoadedAgent, sessionId: string, params: { url: string; title?: string; joinAt?: string; intro?: string; personId?: string }): Promise<MeetingOutcome<MeetingRow>> {
    const url = params.url.trim()
    const provider = meetingProviderOf(url)
    if (!provider) return { ok: false, refusal: 'invalidLink' }
    if (!JOINABLE_MEETING_PROVIDERS.includes(provider)) return { ok: false, refusal: 'unsupported' }
    const ongoing = await ongoingMeetings(agent.id)
    const same = ongoing.find(meeting => meeting.url === url)
    if (same) return { ok: true, value: same }
    if (ongoing.some(occupies)) return { ok: false, refusal: 'busy' }

    const joinAt = plannedFor(params.joinAt)
    const startedAt = now()
    const title = params.title?.trim() || PROVIDER_TITLE[provider]
    const row: MeetingRow = { id: newId(), agentId: agent.id, sessionId, botId: null, provider, title, url, state: 'joining', failure: null, events: [], recap: null, transcriptPath: transcriptPathOf(title, startedAt), startedAt, liveAt: null, endedAt: null, endWokeAt: null, joinAt, intro: params.intro?.trim() || null, personId: params.personId ?? null }
    const record = async () => {
        await insertMeeting(row)
        await startTranscript(agent.id, row.transcriptPath!, { title, url, startedAt }).catch(err => logger.warn({ err, meetingId: row.id }, 'meeting transcript not started'))
    }
    if (joinAt) {
        // A call planned for later checks the machine again when it sets out.
        const room = await plannedRoom()
        if (!room.ok) return room
        await record()
        planJoin(agent.id, row.id, joinAt)
        return { ok: true, value: row }
    }
    return withRoomForACall(async () => {
        await record()
        const sent = await sendBot(agent, row)
        if (!sent.ok) {
            await deleteMeeting(agent.id, row.id)
            return sent
        }
        return { ok: true, value: { ...row, botId: sent.value } }
    })
}

// A Small machine is told so when the call is planned, not only when its time comes.
async function plannedRoom(): Promise<MeetingOutcome<true>> {
    const slots = await meetingSlots()
    if (slots === 0) return { ok: false, needsMachine: MEETING_MACHINE_SIZE }
    return { ok: true, value: true }
}

async function sendBot(agent: LoadedAgent, row: MeetingRow): Promise<MeetingOutcome<string>> {
    const botId = newId()
    await patchMeeting(agent.id, row.id, { botId })
    try {
        const bot = await startMeetBot({
            botId,
            meetingId: row.id,
            agentId: agent.id,
            url: row.url,
            name: shownName(agent),
            onEvent: event => {
                const update = updateOf(event)
                if (update) void applyMeetingUpdate(agent.id, row.id, botId, update).catch(err => logger.warn({ err, meetingId: row.id }, 'meeting update lost'))
            },
            onExit: stderr => {
                bots.delete(botId)
                void botGone(agent.id, row.id, botId, stderr).catch(err => logger.warn({ err, meetingId: row.id }, 'meeting end lost'))
            },
        })
        bots.set(botId, bot)
        // Left, or tried again, while the bot was being installed: it goes straight back out.
        const current = await getMeeting(agent.id, row.id)
        if (!current || current.botId !== botId || !isMeetingOngoing(current.state)) bot.leave()
        return { ok: true, value: botId }
    } catch (err) {
        logger.warn({ err, meetingId: row.id }, 'the meeting bot could not be installed or started')
        await patchMeeting(agent.id, row.id, { botId: null })
        return { ok: false, refusal: 'unavailable' }
    }
}

// The bot process ended: a call it never told the end of ends here, as a failure when it never got in.
async function botGone(agentId: string, meetingId: string, botId: string, stderr: string): Promise<void> {
    const row = await getMeeting(agentId, meetingId)
    if (!row || row.botId !== botId || !isMeetingOngoing(row.state)) return
    if (!row.liveAt) logger.warn({ meetingId, stderr: stderr.slice(-1500) }, 'the meeting bot stopped before getting in')
    await applyMeetingUpdate(agentId, meetingId, botId, row.liveAt ? { kind: 'state', at: now(), state: 'ended' } : { kind: 'state', at: now(), state: 'failed', failure: 'unavailable' })
}

function planJoin(agentId: string, meetingId: string, joinAt: string): void {
    clearTimeout(planned.get(meetingId))
    // setTimeout holds 24.8 days at most: a call further out is checked again then.
    const delay = Math.min(Math.max(0, Date.parse(joinAt) - Date.now()), 2 ** 31 - 1)
    const timer = setTimeout(() => {
        planned.delete(meetingId)
        void setOut(agentId, meetingId).catch(err => logger.warn({ err, meetingId }, 'a planned meeting did not set out'))
    }, delay)
    timer.unref()
    planned.set(meetingId, timer)
}

// Why a call planned for later did not set out at its hour.
const plannedFailureOf = (refused: Extract<MeetingOutcome<unknown>, { ok: false }>): MeetingFailure => ('needsMachine' in refused ? 'cancelled' : refused.refusal === 'busy' ? 'busy' : 'unavailable')

// The hour of a planned call: the coworker must be free and the machine is asked again. A call it
// cannot set out for fails, and wakes it to say why.
async function setOut(agentId: string, meetingId: string): Promise<void> {
    const row = await getMeeting(agentId, meetingId)
    if (!row || row.state !== 'joining' || row.botId) return
    if (row.joinAt && Date.parse(row.joinAt) > Date.now() + JOIN_NOW_MARGIN_MS) return planJoin(agentId, meetingId, row.joinAt)
    const agent = await getAgent(agentId)
    const sent: MeetingOutcome<string> = (await inAnotherCall(agentId, meetingId))
        ? { ok: false, refusal: 'busy' }
        : await withRoomForACall(async () => {
              await patchMeeting(agentId, meetingId, { joinAt: null })
              return sendBot(agent, row)
          })
    if (!sent.ok) await applyMeetingUpdate(agentId, meetingId, '', { kind: 'state', at: now(), state: 'failed', failure: plannedFailureOf(sent) })
}

// Try again, from the card of a call the coworker could not join: a new bot for the same call.
export async function retryMeeting(agent: LoadedAgent, meetingId: string): Promise<MeetingOutcome<Meeting>> {
    const row = await getMeeting(agent.id, meetingId)
    if (!row) return { ok: false, refusal: 'notFound' }
    if (row.state !== 'failed') return { ok: true, value: meetingView(row) }
    if (await inAnotherCall(agent.id)) return { ok: false, refusal: 'busy' }
    return withRoomForACall(async () => {
        // A new attempt from scratch, joined now: its end wakes the coworker again.
        await patchMeeting(agent.id, meetingId, { state: 'joining', failure: null, liveAt: null, endedAt: null, endWokeAt: null, joinAt: null })
        const sent = await sendBot(agent, { ...row, state: 'joining' })
        if (!sent.ok) {
            await patchMeeting(agent.id, meetingId, { state: 'failed', failure: 'unavailable' })
            return sent
        }
        return { ok: true, value: meetingView((await getMeeting(agent.id, meetingId)) ?? row) }
    })
}

export async function leaveMeeting(agent: LoadedAgent, meetingId: string): Promise<MeetingOutcome<Meeting>> {
    const row = await getMeeting(agent.id, meetingId)
    if (!row) return { ok: false, refusal: 'notFound' }
    if (!isMeetingOngoing(row.state)) return { ok: true, value: meetingView(row) }
    const bot = row.botId ? bots.get(row.botId) : undefined
    bot?.leave()
    // Out of a call it sat in, the bot tells the end itself, which wakes the coworker for the summary.
    if (!bot || !row.liveAt) await closeMeeting(agent.id, row)
    return { ok: true, value: meetingView((await getMeeting(agent.id, meetingId)) ?? row) }
}

// A call the coworker sat in ends as any other, and wakes it for the summary. One it never entered (a
// join planned for later, cancelled) has nothing to sum up and nobody to wake.
async function closeMeeting(agentId: string, row: MeetingRow): Promise<void> {
    clearTimeout(planned.get(row.id))
    planned.delete(row.id)
    const at = now()
    if (row.liveAt) return void (await applyMeetingUpdate(agentId, row.id, row.botId ?? '', { kind: 'state', at, state: 'ended' }))
    await patchMeeting(agentId, row.id, { state: 'ended', endedAt: at, endWokeAt: at, events: [...row.events, { at, kind: 'left' }] })
}

export async function postInMeeting(agent: LoadedAgent, meetingId: string, text: string): Promise<MeetingOutcome<Meeting>> {
    const row = await getMeeting(agent.id, meetingId)
    if (!row) return { ok: false, refusal: 'notFound' }
    const bot = row.botId ? bots.get(row.botId) : undefined
    if (row.state !== 'live' || !bot) return { ok: false, refusal: 'over' }
    await writeInCall(agent.id, row, bot, shownName(agent), text)
    return { ok: true, value: meetingView((await getMeeting(agent.id, meetingId)) ?? row) }
}

async function writeInCall(agentId: string, row: MeetingRow, bot: MeetBotHandle, name: string, text: string): Promise<void> {
    bot.send({ action: 'chat_send', text })
    const at = now()
    await appendMeetingEvent(agentId, row.id, { at, kind: 'posted', text })
    if (row.transcriptPath) await appendTranscript(agentId, row.transcriptPath, `**${name}** in the chat (${at.slice(11, 16)}): ${text}`).catch(err => logger.warn({ err, meetingId: row.id }, 'meeting transcript line lost'))
}

export async function recordRecap(agent: LoadedAgent, meetingId: string, recap: MeetingRecap): Promise<MeetingOutcome<Meeting>> {
    const row = await getMeeting(agent.id, meetingId)
    if (!row) return { ok: false, refusal: 'notFound' }
    // A summary only follows a call the coworker sat in until its end.
    if (row.state !== 'ended') return { ok: false, refusal: 'notEnded' }
    await patchMeeting(agent.id, meetingId, { recap })
    if (!row.events.some(event => event.kind === 'recapSent')) await appendMeetingEvent(agent.id, meetingId, { at: now(), kind: 'recapSent' })
    return { ok: true, value: meetingView((await getMeeting(agent.id, meetingId)) ?? row) }
}

// What the bot in the call heard. A bot replaced by Try again speaks no more for the meeting.
async function applyMeetingUpdate(agentId: string, meetingId: string, botId: string, update: MeetingUpdate, deps: MeetingWakeDeps = {}): Promise<Meeting | null> {
    const row = await getMeeting(agentId, meetingId)
    if (!row) return null
    if (row.botId && row.botId !== botId) return meetingView(row)
    const agent = await getAgent(agentId)
    const name = shownName(agent)
    const applied = applyUpdate(row, update, name)
    await patchMeeting(agentId, meetingId, applied.patch)
    if (applied.transcriptLine && row.transcriptPath) await appendTranscript(agentId, row.transcriptPath, applied.transcriptLine).catch(err => logger.warn({ err, meetingId }, 'meeting transcript line lost'))
    const current = (await getMeeting(agentId, meetingId)) ?? row
    if (applied.notifyWaiting) await sendNotification({ kind: 'info', agentId, sessionId: row.sessionId, message: `Waiting to be let in to "${row.title}". Let ${name} in from the call.` }).catch(err => logger.warn({ err, meetingId }, 'meeting waiting notification not sent'))
    // Once in, the coworker says what it is in the chat of the call, before anything else.
    const bot = current.botId ? bots.get(current.botId) : undefined
    if (applied.patch.state === 'live' && row.state !== 'live' && current.intro && bot) await writeInCall(agentId, current, bot, name, current.intro)
    if (applied.heard) wakeOnHeard(current, applied.heard, deps)
    if (applied.wakeEnd) void wakeOnEnd(agentId, meetingId, deps).catch(err => logger.warn({ err, meetingId }, 'meeting end wake failed'))
    return meetingView(current)
}

// At start: the calls planned for later are planned again, and a call whose bot went down with the
// engine ends (a summary of what was heard) or fails.
export async function resumeMeetings(): Promise<void> {
    await rm(meetScreensRoot(), { recursive: true, force: true }).catch(err => logger.warn({ err }, 'old meeting bot screenshots not removed'))
    for (const agentId of await listAgentIdsOnDisk()) {
        const ongoing = await ongoingMeetings(agentId).catch(err => {
            logger.warn({ err, agentId }, 'meetings of a coworker not resumed')
            return []
        })
        for (const row of ongoing) {
            if (row.state === 'joining' && !row.botId && row.joinAt && Date.parse(row.joinAt) > Date.now() - LATE_JOIN_MS) planJoin(agentId, row.id, row.joinAt)
            else if (row.liveAt) await applyMeetingUpdate(agentId, row.id, row.botId ?? '', { kind: 'state', at: now(), state: 'ended' })
            else await applyMeetingUpdate(agentId, row.id, row.botId ?? '', { kind: 'state', at: now(), state: 'failed', failure: 'unavailable' })
        }
    }
}

export function stopMeetingPlans(): void {
    for (const timer of planned.values()) clearTimeout(timer)
    planned.clear()
}
