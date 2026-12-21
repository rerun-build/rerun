// The calls of a managed app the Rerun credit pays for, as the ledger names them
// (`managed.<provider>.<operation>`, see managedCall.service) and Usage lists them.
const MANAGED_USAGE_SOURCES = ['managed.x.post', 'managed.x.post_read', 'managed.x.user_read', 'managed.x.dm', 'managed.x.dm_read', 'managed.x.delete'] as const

export type ManagedUsageSource = (typeof MANAGED_USAGE_SOURCES)[number]

export function isManagedUsageSource(source: string): source is ManagedUsageSource {
    return (MANAGED_USAGE_SOURCES as readonly string[]).includes(source)
}
