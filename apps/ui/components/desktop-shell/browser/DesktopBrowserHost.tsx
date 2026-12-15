'use client'

import { useEffect } from 'react'

import { desktopShell } from '@/lib/desktop-shell/client'
import { SHELL_WINDOW_ID, useBrowserWindowsStore } from '@/stores/browser-windows.store'

// Rerun's browser, in the desktop app: when the person keeps links in Rerun, the shell asks for it and
// lays its own page over the box of a browser window (`BrowserWindowsHost`). The shell has one such
// page at a time: a new link replaces the one shown. Does nothing outside the desktop app.
export function DesktopBrowserHost() {
    useEffect(() => {
        const browser = desktopShell('browser')?.browser
        if (!browser) return
        const store = useBrowserWindowsStore.getState
        const stopOpen = browser.onOpen(url => store().showShell(url))
        const stopState = browser.onState(next => {
            const shown = store().windows.find(entry => entry.id === SHELL_WINDOW_ID)
            if (!next.open) return store().close(SHELL_WINDOW_ID)
            if (!shown) return
            // Before the first page loads, the shell knows no address yet: the link stays shown.
            store().patch(SHELL_WINDOW_ID, { url: next.url || shown.url, title: next.title || shown.title, canGoBack: next.canGoBack, canGoForward: next.canGoForward })
        })
        browser.attach()
        return () => {
            stopOpen()
            stopState()
        }
    }, [])
    return null
}
