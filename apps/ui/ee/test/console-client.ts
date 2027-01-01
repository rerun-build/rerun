import { MICROS_PER_CREDIT } from '@rerun/contracts'

import type { ConsoleWorkspace } from '@/ee/components/organization/types'

// A client as the views of the console draw it: live, with 100 credits.
export const client = (name: string, { credits = 100, ...overrides }: Partial<ConsoleWorkspace> & { credits?: number } = {}): ConsoleWorkspace => ({
    id: 7,
    name: `Client ${name}`,
    iconUrl: null,
    status: 'active',
    memberCount: 2,
    coworkerCount: 1,
    coworkers: [{ id: 'c1', name: 'Nova', look: null, status: 'idle' }],
    pendingAdmin: null,
    creditMicros: credits * MICROS_PER_CREDIT,
    creditGiven: true,
    spentPerDayMicros: 0,
    machine: 'running',
    diskPercent: null,
    lastActivityAt: null,
    ...overrides,
})

// Created, its admin invited, nobody in yet.
export const invited = { memberCount: 0, coworkerCount: 0, coworkers: [], machine: 'none', pendingAdmin: { invitationId: 'i', email: 'nadia@delta.test', expired: false } } satisfies Partial<ConsoleWorkspace>
