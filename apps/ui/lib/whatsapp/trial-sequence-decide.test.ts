import { describe, expect, it } from 'vitest'
import { isFirstSweepOfSlot, openTrialSlot, pickTrialMessage, type TrialSignals, type TrialSlot } from './trial-sequence-decide'

const HOUR = 60 * 60_000
const DAY = 24 * HOUR

const START = new Date('2026-10-10T14:00:00.000Z')
const TRIAL_ENDS_AT = new Date(START.getTime() + 5 * DAY)
// The Getting Started reward adds three days to a running trial.
const EXTENDED_ENDS_AT = new Date(START.getTime() + 8 * DAY)

const at = (hours: number) => new Date(START.getTime() + hours * HOUR)
const slotOf = (day: number, lastDay = 4): TrialSlot => ({ day, startedAt: START, lastDay })
const nowOf = (day: number) => at(day === 0 ? 3.5 : day * 24 + 0.5)

function signals(overrides: Partial<TrialSignals> = {}): TrialSignals {
    return {
        cancelled: false,
        repliedAt: null,
        lastWhatsAppAt: null,
        // The three actions done: the cases below are about the days without an action to ask for.
        done: { ai: true, tool: true, team: true },
        sent: new Set(),
        sendable: () => true,
        emailedRecently: new Set(),
        moreTimeOffered: null,
        hasMobileApp: true,
        ...overrides,
    }
}

const pick = (day: number, overrides: Partial<TrialSignals> = {}) => pickTrialMessage(signals(overrides), slotOf(day), nowOf(day))
const pickExtended = (day: number, overrides: Partial<TrialSignals> = {}) => pickTrialMessage(signals(overrides), slotOf(day, 7), nowOf(day))

describe('openTrialSlot', () => {
    it('opens day 0 three hours after the signup, and every other day at the signup hour', () => {
        expect(openTrialSlot(START, TRIAL_ENDS_AT, at(2.9))).toBeNull()
        expect(openTrialSlot(START, TRIAL_ENDS_AT, at(3))).toEqual({ day: 0, startedAt: START, lastDay: 4 })
        expect(openTrialSlot(START, TRIAL_ENDS_AT, at(23.9))).toBeNull()
        expect(openTrialSlot(START, TRIAL_ENDS_AT, at(24))).toEqual({ day: 1, startedAt: START, lastDay: 4 })
        expect(openTrialSlot(START, TRIAL_ENDS_AT, at(4 * 24 + 1))).toEqual({ day: 4, startedAt: START, lastDay: 4 })
    })

    it('drops a slot missed by six hours, and has nothing past the trial', () => {
        expect(openTrialSlot(START, TRIAL_ENDS_AT, at(24 + 5.9))?.day).toBe(1)
        expect(openTrialSlot(START, TRIAL_ENDS_AT, at(24 + 6))).toBeNull()
        expect(openTrialSlot(START, TRIAL_ENDS_AT, at(5 * 24 + 1))).toBeNull()
        expect(openTrialSlot(START, TRIAL_ENDS_AT, at(-1))).toBeNull()
    })

    it('keeps counting from the signup on an extended trial, and ends with it', () => {
        expect(openTrialSlot(START, EXTENDED_ENDS_AT, at(4 * 24 + 1))).toEqual({ day: 4, startedAt: START, lastDay: 7 })
        expect(openTrialSlot(START, EXTENDED_ENDS_AT, at(7 * 24 + 1))).toEqual({ day: 7, startedAt: START, lastDay: 7 })
        expect(openTrialSlot(START, EXTENDED_ENDS_AT, at(8 * 24 + 1))).toBeNull()
    })
})

describe('isFirstSweepOfSlot', () => {
    const MINUTE = 60_000
    const sweepAt = (day: number, minutes: number) => new Date(START.getTime() + (day === 0 ? 3 * HOUR : day * DAY) + minutes * MINUTE)

    it('is the one sweep that falls within the first interval of the slot', () => {
        expect(isFirstSweepOfSlot(slotOf(0), sweepAt(0, 0))).toBe(true)
        expect(isFirstSweepOfSlot(slotOf(0), sweepAt(0, 14))).toBe(true)
        expect(isFirstSweepOfSlot(slotOf(0), sweepAt(0, 15))).toBe(false)
        expect(isFirstSweepOfSlot(slotOf(2), sweepAt(2, 9))).toBe(true)
        expect(isFirstSweepOfSlot(slotOf(2), sweepAt(2, 30))).toBe(false)
    })
})

describe('pickTrialMessage', () => {
    const none = { ai: false, tool: false, team: false }

    it('says nothing once the three actions are done, until the last day', () => {
        for (const day of [0, 1, 2, 3]) expect(pick(day)).toEqual({ skip: 'nothing_to_say' })
        expect(pick(4)).toEqual({ skip: 'nothing_to_say' })
    })

    it('stops for someone who replied, and never sends twice within the same day', () => {
        expect(pick(1, { done: none, repliedAt: at(10) })).toEqual({ skip: 'replied' })
        expect(pick(1, { done: none, repliedAt: at(-48) })).toEqual({ key: 'trial_connect_ai', day: 1 })
        expect(pick(1, { done: none, lastWhatsAppAt: at(10) })).toEqual({ skip: 'daily_cap' })
        expect(pick(1, { done: none, lastWhatsAppAt: at(3.5) })).toEqual({ key: 'trial_connect_ai', day: 1 })
    })
})

describe('the three actions', () => {
    const none = { ai: false, tool: false, team: false }

    it('asks for the first action not done yet on the slots of day 0, 1 and 2', () => {
        expect(pick(0, { done: none })).toEqual({ key: 'trial_connect_ai', day: 0 })
        expect(pick(1, { done: { ...none, ai: true } })).toEqual({ key: 'trial_connect_channels', day: 1 })
        expect(pick(2, { done: { ai: true, tool: true, team: false } })).toEqual({ key: 'trial_invite_team', day: 2 })
    })

    it('never sends the same message twice, and moves to the next action', () => {
        expect(pick(1, { done: none, sent: new Set(['trial_connect_ai']) })).toEqual({ key: 'trial_connect_channels', day: 1 })
        expect(pick(2, { done: none, sent: new Set(['trial_connect_ai', 'trial_connect_channels', 'trial_invite_team']) })).toEqual({ skip: 'nothing_to_say' })
    })

    it('asks for no action after day 2', () => {
        expect(pick(3, { done: none })).toEqual({ skip: 'nothing_to_say' })
    })

    it('leaves a subject an email asked for in the last day', () => {
        expect(pick(1, { done: none, emailedRecently: new Set(['ai']) })).toEqual({ key: 'trial_connect_channels', day: 1 })
    })

    it('skips a message whose template Bird has not approved yet', () => {
        expect(pick(0, { done: none, sendable: key => key !== 'trial_connect_ai' })).toEqual({ key: 'trial_connect_channels', day: 0 })
        expect(pick(1, { done: none, sendable: () => false })).toEqual({ skip: 'nothing_to_say' })
    })
})

describe('the mobile app on day 3', () => {
    it('sends the link once to someone without the app', () => {
        expect(pick(3, { hasMobileApp: false })).toEqual({ key: 'trial_mobile_app', day: 3 })
        expect(pick(3, { hasMobileApp: false, sent: new Set(['trial_mobile_app']) })).toEqual({ skip: 'nothing_to_say' })
        expect(pick(3)).toEqual({ skip: 'nothing_to_say' })
    })

    it('waits for Bird to approve the template, and keeps to day 3', () => {
        expect(pick(3, { hasMobileApp: false, sendable: key => key !== 'trial_mobile_app' })).toEqual({ skip: 'nothing_to_say' })
        expect(pick(2, { hasMobileApp: false })).toEqual({ skip: 'nothing_to_say' })
    })

    it('leaves a 4-day trial to the offer of its last day', () => {
        expect(pickTrialMessage(signals({ hasMobileApp: false, moreTimeOffered: 'regular' }), slotOf(3, 3), nowOf(3))).toEqual({ key: 'trial_more_time', day: 3 })
    })
})

describe('the offer of the last day', () => {
    it('goes once, on the last day, to someone it applies to', () => {
        expect(pick(4, { moreTimeOffered: 'regular' })).toEqual({ key: 'trial_more_time', day: 4 })
        expect(pick(4, { moreTimeOffered: 'regular', sent: new Set(['trial_more_time']) })).toEqual({ skip: 'nothing_to_say' })
        expect(pick(4, { moreTimeOffered: null })).toEqual({ skip: 'nothing_to_say' })
        expect(pick(3, { moreTimeOffered: 'regular' })).toEqual({ skip: 'nothing_to_say' })
    })

    it('speaks to someone who tried and has not seen enough yet with its own message, never both', () => {
        expect(pick(4, { moreTimeOffered: 'light' })).toEqual({ key: 'trial_more_time_light', day: 4 })
        expect(pick(4, { moreTimeOffered: 'light', sent: new Set(['trial_more_time']) })).toEqual({ skip: 'nothing_to_say' })
        expect(pick(4, { moreTimeOffered: 'regular', sent: new Set(['trial_more_time_light']) })).toEqual({ skip: 'nothing_to_say' })
    })

    it('waits for Bird to approve the template', () => {
        expect(pick(4, { moreTimeOffered: 'regular', sendable: key => key !== 'trial_more_time' })).toEqual({ skip: 'nothing_to_say' })
    })

    it('never goes to a trial cancelled since', () => {
        expect(pick(4, { moreTimeOffered: 'regular', cancelled: true })).toEqual({ skip: 'cancelled' })
    })

    it('waits for the last day of an extended trial', () => {
        expect(pickExtended(4, { moreTimeOffered: 'regular' })).toEqual({ skip: 'nothing_to_say' })
        expect(pickExtended(7, { moreTimeOffered: 'regular' })).toEqual({ key: 'trial_more_time', day: 7 })
    })
})
