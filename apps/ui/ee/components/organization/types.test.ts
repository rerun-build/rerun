import { describe, expect, it } from 'vitest'

import { consoleStatusOf } from './types'

describe('consoleStatusOf', () => {
    it.each([
        [{ status: 'suspended', machine: 'archiving', leftMicros: 5, creditGiven: true }, 'suspended'],
        [{ status: 'archived', machine: 'archiving', leftMicros: 5, creditGiven: true }, 'archiving'],
        [{ status: 'archived', machine: 'archived', leftMicros: 0, creditGiven: true }, 'archived'],
        [{ status: 'active', machine: 'restoring', leftMicros: 5, creditGiven: true }, 'restoring'],
        [{ status: 'active', machine: 'none', leftMicros: 5, creditGiven: true }, 'provisioning'],
        [{ status: 'active', machine: 'none', leftMicros: 0, creditGiven: true }, 'provisioning'],
        [{ status: 'archived', machine: 'none', leftMicros: 5, creditGiven: true }, 'archived'],
        [{ status: 'active', machine: 'running', leftMicros: 5, creditGiven: true }, 'active'],
        [{ status: 'active', machine: 'running', leftMicros: 0, creditGiven: true }, 'outOfCredit'],
        [{ status: 'active', machine: 'running', leftMicros: 0, creditGiven: false }, 'active'],
    ] as const)('reads %j as %s', (workspace, expected) => {
        expect(consoleStatusOf(workspace)).toBe(expected)
    })
})
