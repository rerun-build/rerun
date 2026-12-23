'use client'

import { useCallback, useEffect, useRef } from 'react'

import { tellApp, useHubEmbed } from '@/lib/hub-embed'

import { BrainDiagramPicture } from './BrainDiagramPicture'

// The diagram inside the mobile app's web view, on the app's own surface: the page stays transparent
// and tells the app the height it drew, so the block grows to it, or that it could not draw.
export function EmbeddedDiagram() {
    const embedded = useHubEmbed('rerunDiagram')
    const frame = useRef<HTMLDivElement>(null)

    const onSettled = useCallback((drawn: boolean) => {
        if (!drawn) return tellApp({ kind: 'failed' })
        const height = frame.current?.getBoundingClientRect().height
        if (height) tellApp({ kind: 'drawn', height: Math.ceil(height) })
    }, [])

    useEffect(() => {
        const node = frame.current
        if (!node) return
        const observer = new ResizeObserver(([entry]) => {
            const height = Math.ceil(entry.contentRect.height)
            if (height && node.querySelector('svg')) tellApp({ kind: 'drawn', height })
        })
        observer.observe(node)
        return () => observer.disconnect()
    }, [embedded])

    return (
        <main className={embedded?.theme === 'dark' ? 'dark' : 'light'}>
            <style>{'html,body{background:transparent!important}nextjs-portal{display:none}'}</style>
            {embedded && (
                <div ref={frame}>
                    <BrainDiagramPicture source={embedded.source} theme={embedded.theme} onSettled={onSettled} />
                </div>
            )}
        </main>
    )
}
