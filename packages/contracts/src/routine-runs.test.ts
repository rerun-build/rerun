import { describe, expect, it } from 'vitest'
import { placeRoutineRuns, type ConversationRoutine } from './routine-runs.js'

const at = (clock: string) => `2026-12-17T${clock}:00.000Z`
const routine = (runs: ConversationRoutine['runs'], extra: Partial<ConversationRoutine> = {}): ConversationRoutine => ({ slug: 'refunds', name: 'Refunds', enabled: true, nextRunAt: at('11:20'), runs, ...extra })
const quiet = (clock: string) => ({ id: clock, at: at(clock), outcome: 'nothing_new' as const, error: null })

describe('placeRoutineRuns (RER-1295)', () => {
    it('folds the quiet checks between two messages into one line, the run that wrote staying a message', () => {
        const messages = [at('09:30'), at('10:40'), at('10:41')]
        const placed = placeRoutineRuns(messages, [routine([quiet('09:40'), quiet('09:50'), { id: 'w', at: at('10:40'), outcome: 'wrote', error: null }, quiet('10:50'), quiet('11:00')])])
        expect([...placed.keys()]).toEqual([0, 2])
        expect(placed.get(0)).toEqual([{ kind: 'quiet', key: '09:40', runs: [at('09:40'), at('09:50')], next: null }])
        expect(placed.get(2)).toEqual([{ kind: 'quiet', key: '10:50', runs: [at('10:50'), at('11:00')], next: at('11:20') }])
    })

    it('breaks a streak on a failure, which says when it is tried again', () => {
        const placed = placeRoutineRuns([at('09:30')], [routine([quiet('09:40'), { id: 'f', at: at('09:50'), outcome: 'failed', error: 'Gmail expired' }, quiet('10:00')])])
        expect(placed.get(0)).toEqual([
            { kind: 'quiet', key: '09:40', runs: [at('09:40')], next: null },
            { kind: 'failed', key: 'f', at: at('09:50'), next: at('10:00'), error: 'Gmail expired' },
            { kind: 'quiet', key: '10:00', runs: [at('10:00')], next: at('11:20') },
        ])
    })

    it('says nothing of the next run of a paused routine', () => {
        const placed = placeRoutineRuns([at('09:30')], [routine([quiet('09:40')], { enabled: false, nextRunAt: null })])
        expect(placed.get(0)).toEqual([{ kind: 'quiet', key: '09:40', runs: [at('09:40')], next: null }])
    })

    it('says when the soonest routine still on runs next', () => {
        const later = routine([quiet('09:40')], { slug: 'digest', nextRunAt: at('14:00') })
        const sooner = routine([], { nextRunAt: at('11:20') })
        const paused = routine([], { slug: 'old', enabled: false, nextRunAt: at('10:00') })
        expect(placeRoutineRuns([at('09:30')], [later, paused, sooner]).get(0)).toEqual([{ kind: 'quiet', key: '09:40', runs: [at('09:40')], next: at('11:20') }])
    })

    it('puts the checks from before the first message it holds above it', () => {
        expect(placeRoutineRuns([at('10:00')], [routine([quiet('09:40')])]).get(-1)).toEqual([{ kind: 'quiet', key: '09:40', runs: [at('09:40')], next: null }])
    })
})
