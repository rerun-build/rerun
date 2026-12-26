// Which environment a Linkup account belongs to, written into its account_name at creation. The
// daily reconciliation deletes the orphans of its own namespace and leaves the others alone.
export function linkupNamespace(): string {
    return process.env.LINKUP_NAMESPACE || 'local'
}

// Every account carries the environment it was created from: one Linkup key serves them all, and
// each reconciliation only judges its own.
export function linkupAccountName(connectionId: string): string {
    return `${linkupNamespace()}:${connectionId}`
}

export function inNamespace(accountName: string | null | undefined, namespace = linkupNamespace()): boolean {
    return !!accountName && accountName.startsWith(`${namespace}:`)
}
