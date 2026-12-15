'use client'

import { useIsMobile } from '@rerun/ui/primitives'
import { useEffect, useRef } from 'react'

import { probeFramingAction } from '@/app/api/_actions/browser-window.actions'
import { openPublishedFrameAction } from '@/app/api/_actions/publish.actions'
import { desktopShell } from '@/lib/desktop-shell/client'
import { openPublishedHref } from '@/lib/published/links'
import { type BrowserWindowEntry, SHELL_WINDOW_ID, useBrowserWindowsStore } from '@/stores/browser-windows.store'

import { BrowserWindow } from './BrowserWindow'

// Each window sits this far up and to the right of the one opened before it.
const CASCADE_STEP = 32
// "Updated just now" stays this long after the coworker changed the page.
const UPDATED_SHOWN_MS = 60_000

// Rerun's browser windows, over the whole app and under its dialogs. Mounted once at the root, so a
// window stays while the person moves to another conversation, coworker or page. z-50 like the chat
// and the side panels, drawn after them so a window stays over the chat a phone shows full screen;
// dialogs and menus portal after it, so they still come on top.
export function BrowserWindowsHost() {
    const windows = useBrowserWindowsStore(state => state.windows)

    useEffect(() => {
        if (windows.length === 0) return
        const onKeyDown = (event: KeyboardEvent) => {
            // Even when a tooltip of its bar takes the same key: one press closes the window.
            if (event.key !== 'Escape') return
            const holder = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('[data-browser-window]')
            if (holder?.dataset.browserWindow) closeWindow(holder.dataset.browserWindow)
        }
        document.addEventListener('keydown', onKeyDown)
        return () => document.removeEventListener('keydown', onKeyDown)
    }, [windows.length])

    if (windows.length === 0) return null
    return (
        <div className="pointer-events-none fixed inset-0 isolate z-50">
            {windows.map(entry => (
                <div key={entry.id} data-browser-window={entry.id} className="absolute inset-x-3 bottom-3 flex items-end max-sm:top-14 max-sm:bottom-auto max-sm:items-start sm:inset-x-4 sm:bottom-4 [&>section]:pointer-events-auto">
                    <HostedWindow entry={entry} />
                </div>
            ))}
        </div>
    )
}

function closeWindow(id: string) {
    if (id === SHELL_WINDOW_ID) desktopShell('browser')?.browser?.close()
    useBrowserWindowsStore.getState().close(id)
}

function HostedWindow({ entry }: { entry: BrowserWindowEntry }) {
    const { focus, reload, patch, setMinimized } = useBrowserWindowsStore.getState()
    // A phone shows the windows full width from the top of the screen: the pile only goes down there.
    const narrow = useIsMobile()
    const cascade = narrow ? { x: 0, y: entry.slot * CASCADE_STEP } : { x: entry.slot * CASCADE_STEP, y: -entry.slot * CASCADE_STEP }
    usePublishedFrame(entry)
    useLinkFrame(entry)
    useUpdatedFades(entry)
    const shell = entry.kind === 'shell' ? desktopShell('browser')?.browser : undefined

    const openInBrowser = () => {
        if (shell) {
            shell.openInSystem()
            return useBrowserWindowsStore.getState().close(entry.id)
        }
        window.open(entry.slug ? openPublishedHref(entry.slug) : entry.url, '_blank', 'noopener,noreferrer')
    }

    return (
        <BrowserWindow
            page={{ id: entry.id, url: entry.url, title: entry.title, src: entry.src, access: entry.access, blocked: entry.blocked, updated: entry.updated }}
            canGoBack={!!entry.canGoBack}
            canGoForward={!!entry.canGoForward}
            onBack={() => shell?.back()}
            onForward={() => shell?.forward()}
            onReload={() => {
                if (shell) shell.reload()
                else reload(entry.id)
                if (entry.updated) patch(entry.id, { updated: false })
            }}
            onOpenInBrowser={openInBrowser}
            onClose={() => closeWindow(entry.id)}
            onFocus={() => focus(entry.id)}
            minimized={entry.minimized}
            onMinimizedChange={minimized => setMinimized(entry.id, minimized)}
            zIndex={entry.z}
            initialOffset={cascade}
            reloadKey={entry.reloadKey}
        >
            {shell ? <ShellPageBox /> : undefined}
        </BrowserWindow>
    )
}

// A ticket lasts a minute: a published page asks for a fresh one when it opens, reloads or changes.
function usePublishedFrame(entry: BrowserWindowEntry) {
    const { id, kind, slug, updatedAt, reloadKey } = entry
    useEffect(() => {
        if (kind !== 'published' || !slug) return
        let cancelled = false
        void openPublishedFrameAction(slug)
            .catch(() => null)
            .then(src => {
                if (!cancelled) useBrowserWindowsStore.getState().patch(id, { src, blocked: src === null })
            })
        return () => {
            cancelled = true
        }
    }, [id, kind, slug, updatedAt, reloadKey])
}

// A link opens at once on its skeleton, and turns into the refused page when the site forbids frames
// or the probe fails. Reload probes again.
function useLinkFrame(entry: BrowserWindowEntry) {
    const { id, kind, href, reloadKey } = entry
    useEffect(() => {
        if (kind !== 'link' || !href) return
        let cancelled = false
        void probeFramingAction(href, window.location.origin)
            .catch(() => ({ framable: false, url: href }))
            .then(({ framable, url }) => {
                if (!cancelled) useBrowserWindowsStore.getState().patch(id, framable ? { url, src: url, blocked: false } : { url, src: null, blocked: true })
            })
        return () => {
            cancelled = true
        }
    }, [id, kind, href, reloadKey])
}

function useUpdatedFades({ id, updated, updatedAt }: BrowserWindowEntry) {
    useEffect(() => {
        if (!updated) return
        const timer = setTimeout(() => useBrowserWindowsStore.getState().patch(id, { updated: false }), UPDATED_SHOWN_MS)
        return () => clearTimeout(timer)
    }, [id, updated, updatedAt])
}

// Whether another browser window sits in front of the box, over part of it.
function coveredByAnotherWindow(box: HTMLElement): boolean {
    const own = box.closest('section')
    const ownZ = Number(own?.style.zIndex) || 0
    const rect = box.getBoundingClientRect()
    return [...document.querySelectorAll<HTMLElement>('[data-browser-window] > section')].some(other => {
        if (other === own || (Number(other.style.zIndex) || 0) <= ownZ) return false
        const area = other.getBoundingClientRect()
        return area.width > 0 && area.height > 0 && area.left < rect.right && area.right > rect.left && area.top < rect.bottom && area.bottom > rect.top
    })
}

// The box the desktop app lays its own page over. The window moves under the pointer, a modal dialog
// or another window may come over it, while the page stays above everything the web draws: its place
// is read on every frame and sent when it changes, and the page hides while something covers it.
function ShellPageBox() {
    const box = useRef<HTMLDivElement>(null)
    useEffect(() => {
        const browser = desktopShell('browser')?.browser
        const element = box.current
        if (!browser || !element) return
        let sent = ''
        let frame = requestAnimationFrame(function follow() {
            const rect = element.getBoundingClientRect()
            const hidden = rect.width === 0 || rect.height === 0 || element.closest('[aria-hidden="true"]') !== null || coveredByAnotherWindow(element)
            const bounds = hidden ? null : { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
            const key = JSON.stringify(bounds)
            if (key !== sent) {
                sent = key
                browser.setBounds(bounds)
            }
            frame = requestAnimationFrame(follow)
        })
        return () => {
            cancelAnimationFrame(frame)
            browser.setBounds(null)
        }
    }, [])
    return <div ref={box} className="absolute inset-0 bg-muted/30" />
}
