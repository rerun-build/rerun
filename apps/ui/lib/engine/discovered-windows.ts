import type { ConnectionSummary } from '@rerun/contracts'

// The windows of the models the daily discovery added (RER-1465), as the connections this tab loaded
// carry them: the chat's gauge reads one for a model this build has no figure for. Kept apart from the
// catalogue so the connections store loads nothing more for it.
const discoveredWindows = new Map<string, number>()

export function rememberCatalogUpdates(connections: readonly Pick<ConnectionSummary, 'catalogUpdate'>[]): void {
    for (const connection of connections) for (const model of connection.catalogUpdate?.added ?? []) if (model.contextWindow) discoveredWindows.set(model.id, model.contextWindow)
}

export function discoveredContextWindow(model: string): number | undefined {
    return discoveredWindows.get(model)
}
