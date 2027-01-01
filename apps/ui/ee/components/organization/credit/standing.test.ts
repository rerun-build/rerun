import { MICROS_PER_CREDIT } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import type { ConsoleWorkspace } from '../types'
import { byStanding, heldMicros, reserveDays, standingOf } from './standing'

const client = (name: string, credits: number, overrides: Partial<ConsoleWorkspace> = {}): ConsoleWorkspace => ({ id: 1, name, iconUrl: null, status: 'active', memberCount: 1, coworkerCount: 0, coworkers: [], pendingAdmin: null, creditMicros: credits * MICROS_PER_CREDIT, creditGiven: true, spentPerDayMicros: 0, machine: 'running', diskPercent: null, lastActivityAt: null, ...overrides })
const perDay = (credits: number) => ({ spentPerDayMicros: credits * MICROS_PER_CREDIT })

const out = client('out', 0, { status: 'outOfCredit' })
const low = client('low', 60, perDay(10))
const fine = client('fine', 400, perDay(10))
const unused = client('unused', 100)
const spent = client('spent', 0)
const own = client('own', 0, { creditGiven: false, ...perDay(5) })

describe('standingOf', () => {
    it('leaves a client without credits to its own AI unless its coworkers are stopped', () => {
        expect([out, low, fine, unused, spent, own].map(standingOf)).toEqual(['needs', 'needs', 'funded', 'funded', 'ownAi', 'ownAi'])
    })
})

describe('byStanding', () => {
    it('puts who needs credits first, without what is put away', () => {
        expect(byStanding([own, unused, fine, spent, client('gone', 50, { status: 'archived' }), low, out]).map(({ name }) => name)).toEqual(['out', 'low', 'fine', 'unused', 'spent', 'own'])
    })
})

describe('the reserve', () => {
    it('counts what the clients hold, never a debt', () => {
        expect(heldMicros([low, client('debt', -20), unused])).toBe(160 * MICROS_PER_CREDIT)
    })

    it('lasts at the pace of the clients that spend credits', () => {
        expect(reserveDays(200 * MICROS_PER_CREDIT, [low, fine, own])).toBe(10)
        expect(reserveDays(200 * MICROS_PER_CREDIT, [unused, own])).toBeNull()
    })
})
