import { getAgentDetailAction } from '@/app/api/_actions/agent.actions'
import { listTriggersAction } from '@/app/api/_actions/agent-routines.actions'
import { planAgentShareAction } from '@/app/api/_actions/agent-share.actions'
import { getCoworkerEmailAction } from '@/app/api/_actions/coworker-email.actions'
import { readCoworkerShareAction } from '@/app/api/_actions/coworker-share.actions'
import type { CoworkerShareApp, CoworkerShareStats } from '@/lib/coworker-share/stats'
import { answering, type DemoBackend } from '@/lib/demo/backend'

import { AGENTS, ago, sessionsOf, USER_NAME } from './northwind'

// What the card of a coworker and its Share dialog read: Northwind's numbers, never a real one's.

const DAY = 24 * 60 * 60_000

const APPS: CoworkerShareApp[] = [
    { slug: 'hubspot', name: 'HubSpot', logo: '/services/hubspot.svg', calls: 412, category: 'sales' },
    { slug: 'gmail', name: 'Gmail', logo: '/services/gmail.svg', calls: 268, category: 'email' },
    { slug: 'linkedin', name: 'LinkedIn', logo: '/services/linkedin.svg', calls: 131, category: 'social' },
    { slug: 'google-calendar', name: 'Google Calendar', logo: '/services/google-calendar.svg', calls: 64, category: 'email' },
]

// A working day: quiet at night, busy from nine.
const HOURLY = [0, 0, 0, 0, 0, 1, 2, 6, 14, 22, 25, 21, 12, 18, 24, 22, 19, 13, 7, 4, 2, 1, 0, 0]

function statsOf(agentId: string): CoworkerShareStats {
    const index = Math.max(0, AGENTS.findIndex(agent => agent.id === agentId))
    const agent = AGENTS[index]
    const runs = 180 + index * 37
    return {
        agentId,
        name: agent?.name ?? 'Coworker',
        look: agent?.look as CoworkerShareStats['look'],
        owner: USER_NAME,
        since: ago(40 * DAY),
        days: 40,
        runs,
        hours: Math.round(runs * 0.6),
        pagesRead: runs * 4,
        words: runs * 520,
        apps: APPS,
        hourly: HOURLY,
        link: '',
    }
}

const nameOf = (agentId: string) => AGENTS.find(agent => agent.id === agentId)?.name ?? 'Coworker'

export const CARD_ACTIONS: DemoBackend['actions'] = [
    answering(getAgentDetailAction, () => null),
    answering(listTriggersAction, () => []),
    answering(getCoworkerEmailAction, agentId => {
        const agent = AGENTS.find(candidate => candidate.id === agentId)
        return agent ? { address: `${agent.handle}@northwind.example`, senderName: agent.name, allowedSenders: [], unknownSenders: 'ask' as const, level: 'open' as const, workspaceReceives: true } : null
    }),
    answering(planAgentShareAction, agentId => ({
        ok: true as const,
        plan: {
            agentName: nameOf(agentId),
            contents: { memories: { count: 6 + sessionsOf(agentId).length * 4, bytes: 48_000 }, database: { count: 2, bytes: 36_000 }, files: { count: 14, bytes: 2_600_000 } },
            warnings: [],
            envKeyCount: 0,
            mcpAuthCount: 0,
            calls: [],
        },
    })),
    answering(readCoworkerShareAction, agentId => ({ stats: statsOf(agentId), link: '', shared: false })),
]
