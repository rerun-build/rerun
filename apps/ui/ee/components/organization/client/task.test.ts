import { MICROS_PER_CREDIT } from '@rerun/contracts'
import { describe, expect, it } from 'vitest'

import { client, invited } from '@/ee/test/console-client'

import { showsUsage, taskOf } from './task'

describe('taskOf', () => {
    it.each([
        ['nothing for a live one', client('a'), null],
        ['its restoration while archived, whatever its machine', client('a', { status: 'archived', machine: 'error' }), 'archived'],
        ['its restoration while suspended', client('a', { status: 'suspended' }), 'archived'],
        ['credits before its machine', client('a', { status: 'outOfCredit', credits: 0, machine: 'error' }), 'credit'],
        ['its machine before going live', client('a', { ...invited, machine: 'error' }), 'machine'],
        ['going live until its admin joined', client('a', { ...invited, status: 'provisioning' }), 'get_live'],
        ['going live until its first coworker', client('a', { coworkerCount: 0 }), 'get_live'],
    ] as const)('asks for %s', (_, workspace, task) => {
        expect(taskOf(workspace)).toBe(task)
    })
})

describe('showsUsage', () => {
    it('leaves out the usage of a new one that spent nothing', () => {
        expect(showsUsage(client('a', invited))).toBe(false)
        expect(showsUsage(client('a', { ...invited, spentPerDayMicros: MICROS_PER_CREDIT }))).toBe(true)
        expect(showsUsage(client('a'))).toBe(true)
    })
})
