import type { HealthKind } from '@rerun/contracts'

import { HealthKit } from './healthkit'
import { HEALTHKIT_TYPES } from './reader'
import { syncDueHealth } from './sync'

let subscriptions: { remove: () => void }[] = []

// Apple Health wakes the app, closed or not, at most once an hour. Null: nothing is shared any more.
export async function wakeForHealth(kinds: readonly HealthKind[] | null): Promise<void> {
    if (!HealthKit) return
    for (const subscription of subscriptions) subscription.remove()
    subscriptions = []
    if (!kinds?.length) {
        await HealthKit.clearBackgroundTypes()
        return
    }
    const types = kinds.flatMap(kind => HEALTHKIT_TYPES[kind])
    await HealthKit.configureBackgroundTypes(types, HealthKit.UpdateFrequency.hourly)
    subscriptions = types.map(type => HealthKit!.subscribeToChanges(type, () => void syncDueHealth()))
}
