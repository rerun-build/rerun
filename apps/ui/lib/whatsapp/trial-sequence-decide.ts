import { DAY_MS } from '@rerun/contracts'
// Which WhatsApp a trial owner gets today, if any: one a day at most, at the hour they signed up,
// each picked by what they did. Pure, so every rule of the sequence is read and tested here.

const HOUR_MS = 60 * 60_000
// The first job has had time to finish, and the evening of the signup is still the same day.
const DAY_ZERO_DELAY_MS = 3 * HOUR_MS
// A slot missed by more than this is dropped: a late deploy or a stalled cron sends nothing stale.
export const SLOT_WINDOW_MS = 6 * HOUR_MS
// Any other WhatsApp to the same person this recently takes the day's place.
const DAILY_CAP_MS = 20 * HOUR_MS
// The actions are asked for on the slots of day 0, 1 and 2.
export const LAST_ACTION_DAY = 2
// Then the link to the mobile app, for someone who does not have it.
const MOBILE_APP_DAY = 3

// The offer of the last day, by whom it speaks to (ee/lib/billing/more-time.ts): one of the two, once.
export const MORE_TIME_MESSAGES = { regular: 'trial_more_time', light: 'trial_more_time_light' } as const

type MoreTimeAudience = keyof typeof MORE_TIME_MESSAGES

export type TrialMessageKey = 'trial_connect_ai' | 'trial_connect_channels' | 'trial_invite_team' | 'trial_mobile_app' | (typeof MORE_TIME_MESSAGES)[MoreTimeAudience]

// The three actions that make a trial pay off, in the order the messages ask for them, each with the
// message that asks for it.
const ACTION_MESSAGES = [
    { action: 'ai', key: 'trial_connect_ai' },
    { action: 'tool', key: 'trial_connect_channels' },
    { action: 'team', key: 'trial_invite_team' },
] as const satisfies readonly { action: string; key: TrialMessageKey }[]

export type TrialAction = (typeof ACTION_MESSAGES)[number]['action']

export type TrialSignals = {
    cancelled: boolean
    repliedAt: Date | null
    lastWhatsAppAt: Date | null
    // Which of the three actions the workspace has done (its AI, a work tool, a teammate).
    done: Record<TrialAction, boolean>
    // The messages already sent during this trial: none goes out twice.
    sent: ReadonlySet<string>
    // The messages Bird can send right now: an action's message is skipped until its template is approved.
    sendable: (key: TrialMessageKey) => boolean
    // The actions an email asked for in the last day: the same subject never goes by both channels
    // within a day.
    emailedRecently: ReadonlySet<TrialAction>
    // Whom the last day's offer of three more days speaks to, if it applies.
    moreTimeOffered: MoreTimeAudience | null
    // The person runs the mobile app, or has a phone that takes its notifications.
    hasMobileApp: boolean
}

// The first days count from the start of the trial, the offer from its end: a trial the Getting
// Started reward extended has its last day later than day 4, and says nothing in between.
export type TrialSlot = { day: number; startedAt: Date; lastDay: number }
export type TrialPick = { key: TrialMessageKey; day: number } | { skip: string }

function slotAt(start: Date, day: number): number {
    return start.getTime() + (day === 0 ? DAY_ZERO_DELAY_MS : day * DAY_MS)
}

export function slotOpensAt(slot: TrialSlot): Date {
    return new Date(slotAt(slot.startedAt, slot.day))
}

// The interval of the sweep's cron (trigger/whatsapp-trial-sequence.ts).
export const SWEEP_TICK_MS = 15 * 60_000

// Only one sweep of a slot falls in its first interval: what has to be said once per slot is said there.
export function isFirstSweepOfSlot(slot: TrialSlot, now: Date): boolean {
    return now.getTime() - slotOpensAt(slot).getTime() < SWEEP_TICK_MS
}

// The trial day whose slot is open right now, or null between two slots.
export function openTrialSlot(startedAt: Date, endsAt: Date, now: Date): TrialSlot | null {
    const day = Math.floor((now.getTime() - startedAt.getTime()) / DAY_MS)
    const lastDay = Math.round((endsAt.getTime() - startedAt.getTime()) / DAY_MS) - 1
    if (day < 0 || day > lastDay) return null
    const opensAt = slotAt(startedAt, day)
    if (now.getTime() < opensAt || now.getTime() >= opensAt + SLOT_WINDOW_MS) return null
    return { day, startedAt, lastDay }
}

function plannedMessage(signals: TrialSignals, slot: TrialSlot): TrialMessageKey | null {
    const once = (key: TrialMessageKey) => !signals.sent.has(key) && signals.sendable(key)
    if (slot.day === slot.lastDay) {
        if (!signals.moreTimeOffered || Object.values(MORE_TIME_MESSAGES).some(key => signals.sent.has(key))) return null
        const key = MORE_TIME_MESSAGES[signals.moreTimeOffered]
        return once(key) ? key : null
    }
    if (slot.day === MOBILE_APP_DAY) return !signals.hasMobileApp && once('trial_mobile_app') ? 'trial_mobile_app' : null
    return null
}

export function pickTrialMessage(signals: TrialSignals, slot: TrialSlot, now: Date): TrialPick {
    if (signals.repliedAt && signals.repliedAt >= slot.startedAt) return { skip: 'replied' }
    if (signals.lastWhatsAppAt && now.getTime() - signals.lastWhatsAppAt.getTime() < DAILY_CAP_MS) return { skip: 'daily_cap' }
    // A trial cancelled before its last day has nothing more to be offered.
    if (slot.day === slot.lastDay && signals.cancelled) return { skip: 'cancelled' }

    // The first three days ask for the first action not done yet, each message once; once they are
    // done (or asked for), the day's own message speaks.
    if (slot.day <= LAST_ACTION_DAY && slot.day !== slot.lastDay) {
        const ask = ACTION_MESSAGES.find(({ action, key }) => !signals.done[action] && !signals.sent.has(key) && !signals.emailedRecently.has(action) && signals.sendable(key))
        if (ask) return { key: ask.key, day: slot.day }
    }

    const key = plannedMessage(signals, slot)
    return key ? { key, day: slot.day } : { skip: 'nothing_to_say' }
}
