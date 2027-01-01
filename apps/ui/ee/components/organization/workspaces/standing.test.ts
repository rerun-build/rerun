import { MICROS_PER_CREDIT } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import type { ConsoleWorkspace } from '../types'
import { badgeToneOf, byStanding, goLiveSteps, inFilter, standingOf } from './standing'

const client = (overrides: Partial<ConsoleWorkspace> = {}): ConsoleWorkspace => ({ id: 1, name: 'Acme', iconUrl: null, status: 'active', memberCount: 2, coworkerCount: 1, coworkers: [], pendingAdmin: null, creditMicros: 500 * MICROS_PER_CREDIT, creditGiven: true, spentPerDayMicros: 0, machine: 'running', diskPercent: 20, lastActivityAt: null, ...overrides })
const invited = (expired: boolean) => client({ memberCount: 0, pendingAdmin: { invitationId: 'i1', email: 'lea@acme.test', expired } })

describe('standingOf', () => {
    it.each([
        ['live once its admin joined and it has a coworker', client(), 'live', 'green'],
        ['setting up without a coworker', client({ coworkerCount: 0 }), 'setup', 'cyan'],
        ['setting up while its admin has a good invitation', invited(false), 'setup', 'cyan'],
        ['needs the agency once the invitation expired', invited(true), 'needs', 'orange'],
        ['needs the agency when its credits run low', client({ creditMicros: 20 * MICROS_PER_CREDIT, spentPerDayMicros: 10 * MICROS_PER_CREDIT }), 'needs', 'orange'],
        ['needs the agency out of credits', client({ status: 'outOfCredit', creditMicros: 0 }), 'needs', 'red'],
        ['needs the agency with a full disk', client({ diskPercent: 95 }), 'needs', 'red'],
        ['archived', client({ status: 'archived' }), 'archived', 'neutral'],
        ['archived on its way there', client({ status: 'archiving' }), 'archived', 'neutral'],
        ['still in the list when suspended', client({ status: 'suspended' }), 'needs', 'red'],
    ] as const)('is %s', (_name, workspace, standing, tone) => {
        expect(standingOf(workspace)).toBe(standing)
        expect(badgeToneOf(workspace)).toBe(tone)
        expect(inFilter(workspace, standing)).toBe(true)
        expect(inFilter(workspace, 'all')).toBe(standing !== 'archived')
    })

    it('puts what needs the agency first and the archived last', () => {
        const sorted = byStanding([client({ id: 1, status: 'archived' }), client({ id: 2 }), client({ id: 3, coworkerCount: 0 }), client({ id: 4, status: 'outOfCredit', creditMicros: 0 })])
        expect(sorted.map(({ id }) => id)).toEqual([4, 3, 2, 1])
    })
})

describe('goLiveSteps', () => {
    it('counts the credits only for a client that was given some', () => {
        expect(goLiveSteps(client({ creditGiven: false, creditMicros: 0 })).map(({ step }) => step)).toEqual(['created', 'admin', 'coworker'])
        expect(goLiveSteps(client({ creditMicros: 0 })).find(({ step }) => step === 'credits')?.done).toBe(false)
    })
})
