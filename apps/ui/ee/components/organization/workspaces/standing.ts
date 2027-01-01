import type { BadgeTone } from '@rerun/ui/primitives'

import { alertOf, byAttention } from '../console-alerts'
import { isBusy, isOpenable, type ConsoleWorkspace } from '../types'

type ClientStanding = 'needs' | 'setup' | 'live' | 'archived'
export type ClientFilter = 'all' | ClientStanding

const isPutAway = ({ status }: Pick<ConsoleWorkspace, 'status'>) => status === 'archived' || isBusy(status)

// It is live once its admin has joined and it has a coworker.
const isLive = ({ memberCount, coworkerCount }: ConsoleWorkspace) => memberCount > 0 && coworkerCount > 0

export const isSettingUp = (workspace: ConsoleWorkspace) => isOpenable(workspace.status) && !isLive(workspace)

// An invitation still good waits for the client, not for the agency.
function needsYou(workspace: ConsoleWorkspace): boolean {
    const alert = alertOf(workspace)
    return !!alert && (alert.severe || alert.kind === 'lowCredit' || (alert.kind === 'invite' && alert.expired))
}

export function standingOf(workspace: ConsoleWorkspace): ClientStanding {
    if (isPutAway(workspace)) return 'archived'
    if (workspace.status === 'suspended' || needsYou(workspace)) return 'needs'
    return isLive(workspace) ? 'live' : 'setup'
}

export const inFilter = (workspace: ConsoleWorkspace, filter: ClientFilter) => (filter === 'all' ? standingOf(workspace) !== 'archived' : standingOf(workspace) === filter)

const ORDER: ClientStanding[] = ['needs', 'setup', 'live', 'archived']

export function byStanding(workspaces: ConsoleWorkspace[]): ConsoleWorkspace[] {
    const sorted = byAttention(workspaces)
    return ORDER.flatMap(standing => sorted.filter(workspace => standingOf(workspace) === standing))
}

export function badgeToneOf(workspace: ConsoleWorkspace): BadgeTone {
    if (workspace.status === 'suspended') return 'red'
    const standing = standingOf(workspace)
    if (standing === 'needs') return alertOf(workspace)?.severe ? 'red' : 'orange'
    return standing === 'live' ? 'green' : standing === 'setup' ? 'cyan' : 'neutral'
}

export type GoLiveStep = 'created' | 'credits' | 'admin' | 'coworker'

// What stands between a new client and live. Credits only count for one that was given some.
export function goLiveSteps(workspace: ConsoleWorkspace): { step: GoLiveStep; done: boolean }[] {
    return [
        { step: 'created', done: true },
        ...(workspace.creditGiven ? [{ step: 'credits' as const, done: workspace.creditMicros > 0 }] : []),
        { step: 'admin', done: workspace.memberCount > 0 },
        { step: 'coworker', done: workspace.coworkerCount > 0 },
    ]
}
