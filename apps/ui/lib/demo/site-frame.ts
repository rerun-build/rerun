import { useEffect, useRef } from 'react'

import { isLandingOrigin } from '@/lib/site'

// A public demo talks only to the page of rerun.build that frames it, read off the frame's referrer:
// anywhere else (opened on its own, framed by a stranger) it says nothing and hears nothing.
function siteOrigin(): string | null {
    if (typeof window === 'undefined' || window.parent === window || !document.referrer) return null
    const origin = new URL(document.referrer).origin
    return isLandingOrigin(origin) ? origin : null
}

export function tellSite(message: { type: string } & Record<string, unknown>): void {
    const origin = siteOrigin()
    if (origin) window.parent.postMessage(message, origin)
}

export function useSiteMessage<T extends { type: string }>(type: T['type'], onMessage: (message: T) => void): void {
    const handler = useRef(onMessage)
    useEffect(() => {
        handler.current = onMessage
    })
    useEffect(() => {
        const origin = siteOrigin()
        if (!origin) return
        const hear = (event: MessageEvent<T>) => {
            if (event.origin === origin && event.source === window.parent && event.data?.type === type) handler.current(event.data)
        }
        window.addEventListener('message', hear)
        return () => window.removeEventListener('message', hear)
    }, [type])
}
