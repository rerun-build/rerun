'use client'

import type { MermaidConfig } from '@streamdown/mermaid'
import { useTheme } from 'next-themes'
import { useEffect, useState } from 'react'

type Renderer = { render: (id: string, source: string, config: MermaidConfig) => Promise<string> }

// Mermaid configures itself globally: every render sets the theme again, so two pages in two themes
// never draw with each other's colours.
let renderer: Promise<Renderer> | null = null
function loadRenderer(): Promise<Renderer> {
    renderer ??= import('@streamdown/mermaid').then(
        ({ createMermaidPlugin }) => {
            const plugin = createMermaidPlugin()
            return {
                render: async (id, source, config) => {
                    const instance = plugin.getMermaid(config)
                    return (await instance.render(id, source)).svg
                },
            }
        },
        // A chunk lost to a deployment is fetched again by the next diagram, not failed for the whole visit.
        error => {
            renderer = null
            throw error
        },
    )
    return renderer
}

// Neutral greys rather than the theme's tokens: Mermaid only reads plain colour values.
const PALETTE = {
    light: { background: 'transparent', primaryColor: '#ffffff', primaryBorderColor: '#d4d4d8', primaryTextColor: '#18181b', lineColor: '#a1a1aa', secondaryColor: '#fafafa', tertiaryColor: '#ffffff', clusterBkg: '#fafafa', clusterBorder: '#e4e4e7', edgeLabelBackground: '#f4f4f5' },
    dark: { background: 'transparent', primaryColor: '#27272a', primaryBorderColor: '#3f3f46', primaryTextColor: '#fafafa', lineColor: '#71717a', secondaryColor: '#18181b', tertiaryColor: '#09090b', clusterBkg: '#18181b', clusterBorder: '#3f3f46', edgeLabelBackground: '#1f1f22' },
}

function configFor(dark: boolean): MermaidConfig {
    const fontFamily = typeof document === 'undefined' ? 'sans-serif' : getComputedStyle(document.body).fontFamily
    return {
        theme: 'base',
        securityLevel: 'strict',
        suppressErrorRendering: true,
        fontFamily,
        themeVariables: { ...PALETTE[dark ? 'dark' : 'light'], fontFamily, fontSize: '14px' },
        flowchart: { curve: 'basis', padding: 12, htmlLabels: true },
    }
}

let renders = 0
const DEBOUNCE_MS = 250

// Mermaid writes the palette into the picture itself: a page printed light needs its diagrams drawn light.
export function renderMermaidSvg(source: string, theme: 'light' | 'dark'): Promise<string> {
    return loadRenderer().then(({ render }) => render(`brain-diagram-${++renders}`, source, configFor(theme === 'dark')))
}

type MermaidState ={ svg: string | null; error: boolean; loading: boolean }

// The last diagram that drew stays on screen while its source is being typed, and an error only
// marks it: half a line never blanks the picture.
// `theme` forces one, for a page drawn in a web view of the mobile app, which follows the phone's.
export function useMermaidSvg(source: string, theme?: 'light' | 'dark'): MermaidState {
    const { resolvedTheme } = useTheme()
    const dark = (theme ?? resolvedTheme) === 'dark'
    const [state, setState] = useState<MermaidState>({ svg: null, error: false, loading: true })

    useEffect(() => {
        let active = true
        const timer = window.setTimeout(
            () => {
                renderMermaidSvg(source, dark ? 'dark' : 'light').then(
                    svg => active && setState({ svg, error: false, loading: false }),
                    () => active && setState(previous => ({ svg: previous.svg, error: true, loading: false })),
                )
            },
            state.svg ? DEBOUNCE_MS : 0,
        )
        return () => {
            active = false
            window.clearTimeout(timer)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- the first drawing goes out at once, the next ones wait for the typing to pause
    }, [source, dark])

    return state
}
