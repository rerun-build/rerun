'use client'

import { removeWebPushSubscriptionAction, saveWebPushSubscriptionAction, webPushPublicKeyAction } from '@/app/api/_actions/web-push.actions'
import { isDesktopShell } from '@/lib/desktop-shell/client'
import { browserPermission } from '@/lib/notifications/browser'

// The desktop app shows its own notifications and runs no service worker (`RegisterSW`).
function webPushSupported(): boolean {
    return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && !isDesktopShell()
}

// Subscribes this browser to the hub's pushes once notifications are allowed, so a question reaches
// the person with every Rerun tab closed. Run on every load of the app as well as when the permission
// is granted: someone who allowed notifications before browser push existed never sees the prompt
// again. Best-effort and silent: the tab's own notifications still work without it.
export async function syncWebPush(): Promise<void> {
    if (!webPushSupported() || browserPermission() !== 'granted') return
    try {
        const publicKey = await webPushPublicKeyAction()
        if (!publicKey) return
        const registration = await navigator.serviceWorker.ready
        const subscription = await subscriptionFor(registration, applicationServerKey(publicKey))
        const { endpoint, keys } = subscription.toJSON()
        if (!endpoint || !keys?.p256dh || !keys.auth) return
        await saveWebPushSubscriptionAction({ endpoint, p256dh: keys.p256dh, auth: keys.auth })
    } catch {}
}

// A subscription made under another key (the hub's VAPID pair changed) would be refused by the push
// service: it is replaced.
async function subscriptionFor(registration: ServiceWorkerRegistration, serverKey: Uint8Array<ArrayBuffer>): Promise<PushSubscription> {
    const existing = await registration.pushManager.getSubscription()
    if (existing && sameBytes(existing.options.applicationServerKey, serverKey)) return existing
    await existing?.unsubscribe()
    return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: serverKey })
}

// Before signing out, while the session can still say whose subscription it is: a shared computer
// stops ringing for the account that left it.
export async function dropWebPush(): Promise<void> {
    if (!webPushSupported()) return
    try {
        const registration = await navigator.serviceWorker.getRegistration()
        const subscription = await registration?.pushManager.getSubscription()
        if (!subscription) return
        try {
            await removeWebPushSubscriptionAction(subscription.endpoint)
        } finally {
            await subscription.unsubscribe()
        }
    } catch {}
}

function applicationServerKey(base64url: string): Uint8Array<ArrayBuffer> {
    const base64 = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
    return Uint8Array.from(atob(base64), char => char.charCodeAt(0))
}

function sameBytes(current: ArrayBuffer | null, expected: Uint8Array): boolean {
    if (!current || current.byteLength !== expected.byteLength) return false
    const bytes = new Uint8Array(current)
    return bytes.every((byte, index) => byte === expected[index])
}
