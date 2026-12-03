import 'server-only'

import { APP_URL } from '@/lib/app-url'

export type WebPushKeys = { publicKey: string; privateKey: string; subject: string }

// The VAPID pair signs every push the hub sends to a browser. Without it a browser is never subscribed
// and the tab's own notifications stay the only ones, as before. Never rotate it: every browser
// subscribed under the old public key would stop receiving anything.
export function webPushKeys(): WebPushKeys | null {
    const publicKey = process.env.WEB_PUSH_VAPID_PUBLIC_KEY?.trim()
    const privateKey = process.env.WEB_PUSH_VAPID_PRIVATE_KEY?.trim()
    if (!publicKey || !privateKey) return null
    return { publicKey, privateKey, subject: process.env.WEB_PUSH_VAPID_SUBJECT?.trim() || defaultSubject() }
}

// The contact a push service writes to about abuse must be an https: URL or a mailto: address: an
// install served over plain http (localhost included) names the project instead.
function defaultSubject(): string {
    return APP_URL.startsWith('https://') ? APP_URL : 'https://rerun.build'
}

// A browser's subscription is a row of `device_tokens` like a phone's, told apart by its platform.
export const WEB_PUSH_PLATFORM = 'web'

// The hub posts to every endpoint saved: only the push services of the browsers (Chrome, Edge on
// Android, Opera and Samsung through FCM; Firefox; Safari; Edge on Windows), never a host of our own.
const PUSH_SERVICE_HOSTS = ['fcm.googleapis.com', '.push.services.mozilla.com', '.push.apple.com', '.notify.windows.com']

export function isPushServiceEndpoint(endpoint: string): boolean {
    try {
        const { protocol, hostname } = new URL(endpoint)
        return protocol === 'https:' && PUSH_SERVICE_HOSTS.some(host => (host.startsWith('.') ? hostname.endsWith(host) : hostname === host))
    } catch {
        return false
    }
}

// Safari takes back the permission of a site whose worker leaves a push without a notification.
export function isApplePushEndpoint(endpoint: string): boolean {
    try {
        return new URL(endpoint).hostname.endsWith('.push.apple.com')
    } catch {
        return false
    }
}
