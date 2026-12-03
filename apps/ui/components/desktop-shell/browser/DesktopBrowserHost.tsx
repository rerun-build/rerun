'use client'

import { DesktopBrowserDialog } from '@/components/desktop-shell/browser/DesktopBrowserDialog'
import { desktopShell } from '@/lib/desktop-shell/client'
import { useCopy } from '@/lib/use-copy'
import type { DesktopBrowserState } from '@rerun/contracts'
import { useEffect, useState } from 'react'

const CLOSED: DesktopBrowserState = { open: false, url: '', loading: false, canGoBack: false, canGoForward: false }

// How long the dialog may move after it opens (the sheet sliding up on a narrow window): its box is
// sent on every frame until then.
const OPENING_MS = 600

// Rerun's browser, in the desktop app: the shell asks for it when the person keeps links in Rerun,
// this dialog draws the bar, and the shell lays the page over the box below it. Renders nothing
// outside the desktop app.
export function DesktopBrowserHost() {
    const [state, setState] = useState<DesktopBrowserState>(CLOSED)
    // The dialog's portal mounts its content a render after `open`: the box is known once it is there.
    const [page, setPage] = useState<HTMLDivElement | null>(null)
    const { copy } = useCopy()

    useEffect(() => {
        const browser = desktopShell('browser')?.browser
        if (!browser) return
        const stopOpen = browser.onOpen((url) => setState({ ...CLOSED, open: true, url, loading: true }))
        // Before the first page loads, the shell knows no address yet: the link stays shown.
        const stopState = browser.onState((next) => setState((previous) => (next.open ? { ...next, url: next.url || previous.url } : CLOSED)))
        browser.attach()
        return () => {
            stopOpen()
            stopState()
        }
    }, [])

    useEffect(() => {
        const browser = desktopShell('browser')?.browser
        if (!state.open || !browser || !page) return
        const send = () => {
            const rect = page.getBoundingClientRect()
            browser.setBounds(rect.width > 0 && rect.height > 0 ? { x: rect.x, y: rect.y, width: rect.width, height: rect.height } : null)
        }
        const observer = new ResizeObserver(send)
        observer.observe(page)
        window.addEventListener('resize', send)
        const until = performance.now() + OPENING_MS
        let frame = requestAnimationFrame(function follow() {
            send()
            if (performance.now() < until) frame = requestAnimationFrame(follow)
        })
        return () => {
            cancelAnimationFrame(frame)
            observer.disconnect()
            window.removeEventListener('resize', send)
        }
    }, [page, state.open])

    const close = () => {
        desktopShell('browser')?.browser?.close()
        setState(CLOSED)
    }

    return (
        <DesktopBrowserDialog
            open={state.open}
            onOpenChange={(open) => {
                if (!open) close()
            }}
            url={state.url}
            pageTitle={state.title}
            favicon={state.favicon}
            loading={state.loading}
            canGoBack={state.canGoBack}
            canGoForward={state.canGoForward}
            onBack={() => desktopShell('browser')?.browser?.back()}
            onForward={() => desktopShell('browser')?.browser?.forward()}
            onReload={() => desktopShell('browser')?.browser?.reload()}
            onCopyLink={() => copy(state.url)}
            onOpenInBrowser={() => {
                desktopShell('browser')?.browser?.openInSystem()
                setState(CLOSED)
            }}
        >
            <div ref={setPage} className="absolute inset-0" />
        </DesktopBrowserDialog>
    )
}
