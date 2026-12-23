'use client'

import { hubEmbedSchema, type HubEmbed, type HubEmbedMessage } from '@rerun/contracts'
import { useEffect, useState } from 'react'

declare global {
    interface Window {
        rerunDiagram?: unknown
        rerunMath?: unknown
    }
}

export const tellApp = (message: HubEmbedMessage) => window.ReactNativeWebView?.postMessage(JSON.stringify(message))

// What the mobile app handed a hub-drawn page as `window.<global>`, read after hydration: the server
// draws the page before the app's value exists. A value it cannot read tells the app it failed.
export function useHubEmbed(global: 'rerunDiagram' | 'rerunMath'): HubEmbed | null {
    const [embedded, setEmbedded] = useState<HubEmbed | null>(null)
    useEffect(() => {
        const take = (value: unknown) => {
            const parsed = hubEmbedSchema.safeParse(value)
            if (parsed.success) setEmbedded(parsed.data)
            else tellApp({ kind: 'failed' })
        }
        take(window[global])
    }, [global])
    return embedded
}
