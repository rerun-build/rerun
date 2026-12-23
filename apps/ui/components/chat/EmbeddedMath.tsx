'use client'

import 'katex/dist/katex.min.css'

import katex from 'katex'
import { useEffect, useMemo, useRef } from 'react'

import { tellApp, useHubEmbed } from '@/lib/hub-embed'

function drawFormula(source: string): string | null {
    try {
        return katex.renderToString(source, { displayMode: true, throwOnError: true })
    } catch {
        return null
    }
}

// A `$$` formula inside the mobile app's web view, on the app's own surface: the page stays
// transparent and tells the app the height it drew, so the block grows to it, or that KaTeX could not
// read it and the app keeps its source.
export function EmbeddedMath() {
    const embedded = useHubEmbed('rerunMath')
    const frame = useRef<HTMLDivElement>(null)
    const html = useMemo(() => (embedded ? drawFormula(embedded.source) : null), [embedded])

    useEffect(() => {
        if (embedded && html === null) tellApp({ kind: 'failed' })
    }, [embedded, html])

    useEffect(() => {
        const node = frame.current
        if (!node) return
        const observer = new ResizeObserver(() => {
            const height = Math.ceil(node.getBoundingClientRect().height)
            if (height) tellApp({ kind: 'drawn', height })
        })
        observer.observe(node)
        return () => observer.disconnect()
    }, [html])

    return (
        <main className={embedded?.theme === 'dark' ? 'dark' : 'light'}>
            <style>{'html,body{background:transparent!important}nextjs-portal{display:none}.katex-display{margin:0}'}</style>
            {html && <div ref={frame} dir="ltr" className="overflow-x-auto px-4 py-3 text-foreground" dangerouslySetInnerHTML={{ __html: html }} />}
        </main>
    )
}
