'use client'

import { iosStoreForTimeZone, type IosStore } from '@rerun/contracts'

import { useClientValue } from './use-client-value'

function readIosStore(): IosStore {
    try {
        return iosStoreForTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone)
    } catch {
        return 'appStore'
    }
}

// Where this visitor installs the iPhone app: TestFlight where the App Store does not list it.
// The App Store on the server and during hydration.
export function useIosStore(): IosStore {
    return useClientValue(readIosStore, 'appStore')
}
