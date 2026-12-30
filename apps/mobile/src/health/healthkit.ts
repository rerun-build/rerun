import { TurboModuleRegistry } from 'react-native'

type HealthKitModule = typeof import('@kingstinct/react-native-healthkit')

// Null in a build made without it (RERUN_MOBILE_HEALTH=off, or older than it): asked for blindly, it
// would throw while the app starts.
function load(): HealthKitModule | null {
    if (!TurboModuleRegistry.get('NitroModules')) return null
    try {
        const healthKit = require('@kingstinct/react-native-healthkit') as HealthKitModule
        return healthKit.isHealthDataAvailable() ? healthKit : null
    } catch {
        return null
    }
}

export const HealthKit = load()
