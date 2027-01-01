import { isOpenable, type ConsoleTemplate, type ConsoleWorkspace } from '../types'

// What stands between an organization and its first template: a client whose coworkers to save, one to hire
// them in, or no client at all.
export type FirstStep = { kind: 'save' | 'hire'; client: ConsoleWorkspace } | { kind: 'create'; client: null }

export const hasCoworkers = ({ coworkerCount }: ConsoleWorkspace) => coworkerCount > 0

export function firstStepOf(workspaces: ConsoleWorkspace[]): FirstStep {
    const open = workspaces.filter(({ status }) => isOpenable(status))
    const staffed = open.find(hasCoworkers)
    if (staffed) return { kind: 'save', client: staffed }
    return open.length > 0 ? { kind: 'hire', client: open[0] } : { kind: 'create', client: null }
}

// It is open, and neither has the template nor is about to.
export function canReceive({ installedIn, installs }: ConsoleTemplate, { id, status }: ConsoleWorkspace): boolean {
    return isOpenable(status) && !installedIn.includes(id) && !installs.some(install => install.workspaceId === id && install.status === 'waiting')
}

// A client that has three templates counts once.
export const clientsWithOne = (templates: ConsoleTemplate[]): number => new Set(templates.flatMap(({ installedIn }) => installedIn)).size

export const isInstalling = ({ templates }: { templates: ConsoleTemplate[] }): boolean => templates.some(({ installs }) => installs.some(({ status }) => status === 'waiting'))
