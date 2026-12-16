import { type IosStore, iosStoreForTimeZone, MOBILE_APP_PACKAGE_ID, MOBILE_STORE_URLS, mobileStoreUrl } from '@rerun/contracts'
import * as Application from 'expo-application'
import { Linking } from 'react-native'

import { clientPlatform } from '@/lib/client-platform'
import { deviceTimeZone } from '@/lib/time'

const PLAY_STORE_APP_URL = `market://details?id=${MOBILE_APP_PACKAGE_ID}`

// The app updates where it was installed, whatever time zone the phone is in today. A build whose
// native side predates this call (an OTA update) throws, and an Xcode build has no store: both fall
// back on the time zone.
async function iosStore(): Promise<IosStore> {
    const environment = await Application.getAppleStoreEnvironmentAsync().catch(() => null)
    if (environment === 'production') return 'appStore'
    if (environment === 'sandbox') return 'testFlight'
    return iosStoreForTimeZone(deviceTimeZone())
}

// A phone without the Play Store app (a de-Googled one, an emulator without Play services) has
// nothing to open `market://` with: the listing on the web is what is left.
export async function openStoreListing(): Promise<void> {
    if (clientPlatform === 'ios') return Linking.openURL(mobileStoreUrl('ios', await iosStore()))
    try {
        await Linking.openURL(PLAY_STORE_APP_URL)
    } catch {
        await Linking.openURL(MOBILE_STORE_URLS.android)
    }
}
