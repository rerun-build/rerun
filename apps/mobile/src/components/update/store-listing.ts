import { MOBILE_APP_PACKAGE_ID, MOBILE_STORE_URLS } from '@rerun/contracts'
import { Linking } from 'react-native'

import { clientPlatform } from '@/lib/client-platform'

const PLAY_STORE_APP_URL = `market://details?id=${MOBILE_APP_PACKAGE_ID}`

// A phone without the Play Store app (a de-Googled one, an emulator without Play services) has
// nothing to open `market://` with: the listing on the web is what is left.
export async function openStoreListing(): Promise<void> {
    if (clientPlatform === 'ios') return Linking.openURL(MOBILE_STORE_URLS.ios)
    try {
        await Linking.openURL(PLAY_STORE_APP_URL)
    } catch {
        await Linking.openURL(MOBILE_STORE_URLS.android)
    }
}
