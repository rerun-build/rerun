// What holds a connection's files open (the process of a vendor CLI, its sessions) lets go before they are
// removed or replaced. A module of its own, importing nothing: the store and the sign-in call these
// hooks, the runtime that holds the files registers them, and none of them waits on another to load.
type ConnectionHook = (connectionId: string) => Promise<void>

const deleting: ConnectionHook[] = []
const homeReplaced: ConnectionHook[] = []

export function onConnectionDeleting(hook: ConnectionHook): void {
    deleting.push(hook)
}

export function onCliHomeReplaced(hook: ConnectionHook): void {
    homeReplaced.push(hook)
}

async function runAll(hooks: ConnectionHook[], connectionId: string): Promise<void> {
    for (const hook of hooks) await hook(connectionId).catch(() => {})
}

export const runConnectionDeleting = (connectionId: string) => runAll(deleting, connectionId)
export const runCliHomeReplaced = (connectionId: string) => runAll(homeReplaced, connectionId)
