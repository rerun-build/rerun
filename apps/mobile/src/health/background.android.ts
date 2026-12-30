import type { HealthKind } from '@rerun/contracts'
import { requireOptionalNativeModule } from 'expo'
import * as TaskManager from 'expo-task-manager'

import { healthReader } from './reader'
import { syncDueHealth } from './sync'

type BackgroundTaskModule = typeof import('expo-background-task')

const HEALTH_TASK = 'rerun-health'
const EVERY_MINUTES = 60

// Null in a build older than it.
const BackgroundTask = healthReader && requireOptionalNativeModule('ExpoBackgroundTask') ? (require('expo-background-task') as BackgroundTaskModule) : null

if (BackgroundTask) {
    TaskManager.defineTask(HEALTH_TASK, async () => {
        await syncDueHealth()
        return BackgroundTask.BackgroundTaskResult.Success
    })
}

// Android runs the task about once an hour with the app closed, where Health Connect lets it be read.
export async function wakeForHealth(kinds: readonly HealthKind[] | null): Promise<void> {
    if (!BackgroundTask || !healthReader) return
    const wanted = Boolean(kinds?.length) && (await healthReader.status()) === 'ready' && (await healthReader.grants()).background === 'allowed'
    const registered = await TaskManager.isTaskRegisteredAsync(HEALTH_TASK)
    if (wanted && !registered) await BackgroundTask.registerTaskAsync(HEALTH_TASK, { minimumInterval: EVERY_MINUTES })
    if (!wanted && registered) await BackgroundTask.unregisterTaskAsync(HEALTH_TASK)
}
