// A grouped row counts as many items as it holds.
export function inboxCount(items: readonly { count?: number }[]): number {
    return items.reduce((sum, item) => sum + (item.count ?? 1), 0)
}
