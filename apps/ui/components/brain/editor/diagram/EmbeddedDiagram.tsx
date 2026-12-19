'use client'

import { brainDiagramEmbedSchema, type BrainDiagramEmbed, type BrainDiagramEmbedMessage } from '@rerun/contracts'
import { useCallback, useEffect, useRef, useState } from 'react'

import { BrainDiagramPicture } from './BrainDiagramPicture'

declare global {
    interface Window {
        rerunDiagram?: unknown
    }
}

const tell = (message: BrainDiagramEmbedMessage) => window.ReactNativeWebView?.postMessage(JSON.stringify(message))

// The diagram inside the mobile app's web view, on the app's own surface: the page stays transparent
// and tells the app the height it drew, so the block grows to it, or that it could not draw.
export function EmbeddedDiagram() {
    const [embedded, setEmbedded] = useState<BrainDiagramEmbed | null>(null)
    const frame = useRef<HTMLDivElement>(null)

    // Read after hydration: the server draws the page before the app's value exists.
    useEffect(() => {
        const take = (value: unknown) => {
            const parsed = brainDiagramEmbedSchema.safeParse(value)
            if (parsed.success) setEmbedded(parsed.data)
            else tell({ kind: 'failed' })
        }
        take(window.rerunDiagram)
    }, [])

    const onSettled = useCallback((drawn: boolean) => {
        if (!drawn) return tell({ kind: 'failed' })
        const height = frame.current?.getBoundingClientRect().height
        if (height) tell({ kind: 'drawn', height: Math.ceil(height) })
    }, [])

    useEffect(() => {
        const node = frame.current
        if (!node) return
        const observer = new ResizeObserver(([entry]) => {
            const height = Math.ceil(entry.contentRect.height)
            if (height && node.querySelector('svg')) tell({ kind: 'drawn', height })
        })
        observer.observe(node)
        return () => observer.disconnect()
    }, [embedded])

    return (
        <main className={embedded?.theme === 'dark' ? 'dark' : undefined}>
            <style>{'html,body{background:transparent!important}nextjs-portal{display:none}'}</style>
            {embedded && (
                <div ref={frame}>
                    <BrainDiagramPicture source={embedded.source} theme={embedded.theme} onSettled={onSettled} />
                </div>
            )}
        </main>
    )
}
