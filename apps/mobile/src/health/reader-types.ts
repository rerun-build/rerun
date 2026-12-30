import type { HealthDay, HealthKind, HealthSource } from '@rerun/contracts'

// `none`: this phone cannot hold any. `missing`: Health Connect is an app to install, or to update.
export type HealthStatus = 'ready' | 'missing' | 'none'

// `allowed`: null where the phone does not tell what was refused, which is always so on an iPhone.
// `background`: whether it may be read with the app closed; an older Health Connect has no such permission.
export type HealthGrants = { allowed: readonly HealthKind[] | null; background: 'allowed' | 'refused' | 'unavailable' }

export type HealthReader = {
    source: HealthSource
    status: () => Promise<HealthStatus>
    // The phone's own permission screen, for the kinds it has not asked about yet.
    ask: (kinds: readonly HealthKind[]) => Promise<HealthGrants>
    grants: () => Promise<HealthGrants>
    readDays: (kinds: readonly HealthKind[], days: readonly Date[]) => Promise<HealthDay[]>
    // The phone's own settings for health data, or the store where Health Connect is missing.
    openSettings: () => void
    openStore: () => void
}
