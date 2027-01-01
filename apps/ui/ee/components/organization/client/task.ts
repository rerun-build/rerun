import { isOpenable, type ConsoleWorkspace } from '../types'
import { isSettingUp } from '../workspaces/standing'

export type ClientTaskKind = 'archived' | 'credit' | 'machine' | 'get_live'

// What needs the agency on the page of a client, the worst first. A live one has no task.
export function taskOf(workspace: ConsoleWorkspace): ClientTaskKind | null {
    if (!isOpenable(workspace.status)) return 'archived'
    if (workspace.status === 'outOfCredit') return 'credit'
    if (workspace.machine === 'error') return 'machine'
    return isSettingUp(workspace) ? 'get_live' : null
}

// One on its way to live that spent nothing has no usage to show.
export const showsUsage = (workspace: ConsoleWorkspace) => !(taskOf(workspace) === 'get_live' && workspace.spentPerDayMicros === 0)
