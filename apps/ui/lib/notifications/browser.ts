'use client'

import type { DesktopShellApi } from '@rerun/contracts'
import { pageAttention } from '@/lib/desktop-shell/attention'
import { desktopShell } from '@/lib/desktop-shell/client'

const SOUND_URL = '/sounds/notification.mp3'

export type BrowserPermission = 'default' | 'granted' | 'denied' | 'unsupported'

export function browserPermission(): BrowserPermission {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported'
    return Notification.permission
}

export async function requestBrowserPermission(): Promise<BrowserPermission> {
    if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported'
    try {
        return await Notification.requestPermission()
    } catch {
        return browserPermission()
    }
}

type ShowNotificationArgs = { title: string; body?: string; tag?: string; icon?: string; onClick?: () => void; url?: string }

const MAX_PENDING_CLICKS = 50

// Kept until the notification is clicked, the oldest dropped past a bound: most are never clicked.
function rememberClick(clicks: Map<string, () => void>, id: string, onClick: () => void): void {
    clicks.delete(id)
    clicks.set(id, onClick)
    if (clicks.size > MAX_PENDING_CLICKS) clicks.delete(clicks.keys().next().value!)
}

// The desktop app shows its own system notifications: one as soon as the person is in another app
// (a window can be on screen without being looked at), and its click brings the window back before
// the page opens what the notification is about.
const desktopClicks = new Map<string, () => void>()
let listeningToDesktopClicks = false

function showDesktopNotification(shell: DesktopShellApi, { title, body, tag, onClick }: ShowNotificationArgs): void {
    if (pageAttention() === 'focused') return
    const id = tag ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
    if (onClick) rememberClick(desktopClicks, id, onClick)
    if (!listeningToDesktopClicks) {
        listeningToDesktopClicks = true
        shell.notifications.onClick(clicked => {
            const handler = desktopClicks.get(clicked)
            desktopClicks.delete(clicked)
            handler?.()
        })
    }
    void shell.notifications.show({ id, title, body, silent: true })
}

// Shown through the service worker, as Chrome on Android accepts no other way, and so that it shares its
// tag with the push the hub sends for the same notification (`public/sw.js`): whichever comes second
// replaces the first. The worker hands the click back to this tab, which opens the conversation
// without a reload; `url` is where a click lands once this tab is gone. A click asks every tab first
// (`rerun:notification-click`) and opens in the first that has it (`rerun:notification-open`), so two
// hidden tabs that rang for the same row do not both open it.
const workerClicks = new Map<string, () => void>()
let listeningToWorker = false
// The workspace whose board this tab shows, so whose notifications it already shows as toasts.
let boardWorkspaceId: number | undefined

type WorkerMessage = { type: 'rerun:notification-click' | 'rerun:notification-open'; id: string } | { type: 'rerun:push-shown-here'; workspaceId: number }

function listenToWorker(): void {
    if (listeningToWorker || !('serviceWorker' in navigator)) return
    listeningToWorker = true
    navigator.serviceWorker.addEventListener('message', (event: MessageEvent<WorkerMessage | null>) => {
        const message = event.data
        if (message?.type === 'rerun:push-shown-here') {
            event.ports[0]?.postMessage(document.visibilityState === 'visible' && boardWorkspaceId !== undefined && message.workspaceId === boardWorkspaceId)
        } else if (message?.type === 'rerun:notification-click') {
            event.ports[0]?.postMessage(workerClicks.has(message.id))
        } else if (message?.type === 'rerun:notification-open') {
            const handler = workerClicks.get(message.id)
            workerClicks.delete(message.id)
            handler?.()
        }
    })
}

// While the board of a workspace is mounted, a push of that workspace arriving with this tab on
// screen is left to its toast.
export function answerPushesOf(workspaceId: number | undefined): () => void {
    boardWorkspaceId = workspaceId
    if (workspaceId !== undefined) listenToWorker()
    return () => {
        if (boardWorkspaceId === workspaceId) boardWorkspaceId = undefined
    }
}

async function showWorkerNotification({ title, body, tag, icon, onClick, url }: ShowNotificationArgs): Promise<boolean> {
    if (!('serviceWorker' in navigator)) return false
    const registration = await navigator.serviceWorker.getRegistration().catch(() => undefined)
    if (!registration?.active) return false
    const clickId = tag ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`
    if (onClick) {
        listenToWorker()
        rememberClick(workerClicks, clickId, onClick)
    }
    try {
        await registration.showNotification(title, { body, tag, icon, data: { clickId, url } })
        return true
    } catch {
        workerClicks.delete(clickId)
        return false
    }
}

// Fires an OS-level notification only when permission is granted and the tab is hidden: while the tab
// is visible the in-app toast is the surface, so an OS notification would be a redundant duplicate.
export function showBrowserNotification(args: ShowNotificationArgs): void {
    const shell = desktopShell('notifications')
    if (shell) return showDesktopNotification(shell, args)
    if (browserPermission() !== 'granted') return
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') return
    const withIcon = { ...args, icon: args.icon ?? '/icon-192.png' }
    void showWorkerNotification(withIcon).then(shown => {
        if (!shown) showPageNotification(withIcon)
    })
}

function showPageNotification({ title, body, tag, icon, onClick }: ShowNotificationArgs): void {
    try {
        const notification = new Notification(title, { body, tag, icon })
        notification.onclick = () => {
            window.focus()
            notification.close()
            onClick?.()
        }
    } catch {
        // Some browsers throw when constructing Notification outside a service worker; ignore.
    }
}

let sound: HTMLAudioElement | null = null

const SOUND_LOCK_PREFIX = 'rerun-notification-sound:'
const SOUND_CLAIM_KEY = 'rerun:notification-sound-claim'
const CLAIM_HOLD_MS = 10_000
const CLAIM_SETTLE_MS = 60

// Every open tab receives the same notification. Only the first to claim its id plays the sound, so
// three tabs ring once. The lock is held long enough that a slower tab finds it taken; a browser
// without Web Locks falls back to a claim in localStorage, read back after a beat to settle a race.
export function playNotificationSoundOnce(notificationId: string): void {
    if (typeof window === 'undefined') return
    if (navigator.locks) {
        void navigator.locks
            .request(SOUND_LOCK_PREFIX + notificationId, { ifAvailable: true }, async lock => {
                if (!lock || claimed(notificationId)) return
                markClaimed(notificationId)
                playNotificationSound()
                await new Promise(resolve => setTimeout(resolve, CLAIM_HOLD_MS))
            })
            .catch(() => {})
        return
    }
    if (claimed(notificationId)) return
    const token = `${notificationId}:${Math.random().toString(36).slice(2)}`
    writeClaim(token)
    setTimeout(() => {
        if (readClaim() === token) playNotificationSound()
    }, CLAIM_SETTLE_MS)
}

const claimedIds = new Set<string>()

function claimed(notificationId: string): boolean {
    return claimedIds.has(notificationId) || readClaim()?.startsWith(`${notificationId}:`) === true
}

function markClaimed(notificationId: string): void {
    claimedIds.add(notificationId)
    writeClaim(`${notificationId}:lock`)
}

function readClaim(): string | null {
    try {
        return localStorage.getItem(SOUND_CLAIM_KEY)
    } catch {
        return null
    }
}

function writeClaim(value: string): void {
    try {
        localStorage.setItem(SOUND_CLAIM_KEY, value)
    } catch {}
}

export function playNotificationSound(): void {
    if (typeof window === 'undefined') return
    try {
        if (!sound) sound = new Audio(SOUND_URL)
        sound.currentTime = 0
        void sound.play().catch(() => {})
    } catch {
        // Autoplay may be blocked until the first user gesture; best-effort.
    }
}
