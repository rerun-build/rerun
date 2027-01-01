import { byRunway, LOW_RUNWAY_DAYS, runwayDays } from '../console-alerts'
import type { ConsoleWorkspace } from '../types'

export type CreditStanding = 'needs' | 'funded' | 'ownAi'

export const isOutOfCredits = ({ status }: Pick<ConsoleWorkspace, 'status'>): boolean => status === 'outOfCredit'

// Who has the next move: the agency, nobody, or the client itself. A client with no credits whose coworkers still work
// runs on its own AI, whether it was never given any or gave them back.
export function standingOf(workspace: ConsoleWorkspace): CreditStanding {
    if (isOutOfCredits(workspace)) return 'needs'
    if (!workspace.creditGiven || workspace.creditMicros <= 0) return 'ownAi'
    const days = runwayDays(workspace)
    return days !== null && days < LOW_RUNWAY_DAYS ? 'needs' : 'funded'
}

const ORDER: CreditStanding[] = ['needs', 'funded', 'ownAi']

export function byStanding(workspaces: ConsoleWorkspace[]): ConsoleWorkspace[] {
    const sorted = byRunway(workspaces)
    return ORDER.flatMap(standing => sorted.filter(workspace => standingOf(workspace) === standing))
}

export const heldMicros = (workspaces: ConsoleWorkspace[]): number => workspaces.reduce((sum, { creditMicros }) => sum + Math.max(creditMicros, 0), 0)

// How long the reserve would carry what the clients spend today, null when they spend nothing.
export function reserveDays(reserveMicros: number, workspaces: ConsoleWorkspace[]): number | null {
    const spentPerDayMicros = workspaces.filter(workspace => standingOf(workspace) !== 'ownAi').reduce((sum, workspace) => sum + workspace.spentPerDayMicros, 0)
    return runwayDays({ creditMicros: reserveMicros, spentPerDayMicros })
}
