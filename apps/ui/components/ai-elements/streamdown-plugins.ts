'use client'

import { cjk } from '@streamdown/cjk'
import { bestEffort } from '@rerun/contracts'
import { useEffect, useMemo, useState } from 'react'
import type { PluginConfig } from 'streamdown'

// Shiki, KaTeX and Mermaid weigh more than the rest of the chat together, and most messages need none
// of them: each is loaded the first time a message has what it renders, then kept for every message.
type HeavyPlugin = 'code' | 'math' | 'mermaid'

const LOADERS: Record<HeavyPlugin, () => Promise<unknown>> = {
    code: () => import('@streamdown/code').then(module => module.code),
    math: () => import('@streamdown/math').then(module => module.math),
    // Mermaid itself keeps its own config, `securityLevel: 'strict'` included.
    mermaid: () => import('@streamdown/mermaid').then(module => module.mermaid),
}

const loaded: Partial<Record<HeavyPlugin, unknown>> = {}
const loading: Partial<Record<HeavyPlugin, Promise<void>>> = {}

// What a markdown text asks for: a fenced block (highlighted by `code`), a Mermaid block, `$$` math.
function heavyPluginsFor(markdown: string): HeavyPlugin[] {
    const needs: HeavyPlugin[] = []
    if (/^\s{0,3}(```|~~~)/m.test(markdown)) needs.push('code')
    if (/^\s{0,3}(```|~~~)\s*mermaid\b/im.test(markdown)) needs.push('mermaid')
    if (markdown.includes('$$')) needs.push('math')
    return needs
}

function load(plugin: HeavyPlugin): Promise<void> {
    loading[plugin] ??= LOADERS[plugin]().then(value => {
        loaded[plugin] = value
    })
    return loading[plugin]
}

// Code blocks are the common case: the highlighter comes in once the browser is really idle, so a
// fence met while an answer streams rarely draws the message a second time.
let codeWarmed = false
function warmCodeWhenIdle() {
    if (codeWarmed || typeof window === 'undefined' || typeof window.requestIdleCallback !== 'function') return
    codeWarmed = true
    window.requestIdleCallback(() => bestEffort(load('code'), 'the code highlighter did not preload'))
}

// Streamdown's plugins for this text: the light ones at once, each heavy one as soon as it has loaded.
// `extra` stays one object per caller, so the plugins object only changes when a plugin lands.
// Streamdown keeps each block it rendered and never renders it again for new plugins: `key` changes
// with the plugins that landed, so the message is drawn anew with them.
export function useStreamdownPlugins(markdown: unknown, extra?: Pick<PluginConfig, 'renderers'>): { plugins: PluginConfig; key: string } {
    const needs = typeof markdown === 'string' ? heavyPluginsFor(markdown) : []
    const missing = needs.filter(plugin => !loaded[plugin])
    const missingKey = missing.join(',')
    const [, landed] = useState(0)
    useEffect(warmCodeWhenIdle, [])
    useEffect(() => {
        if (!missingKey) return
        let active = true
        void Promise.all(missingKey.split(',').map(plugin => load(plugin as HeavyPlugin))).then(
            () => active && landed(count => count + 1),
            err => console.warn('[chat] a markdown plugin did not load', err),
        )
        return () => {
            active = false
        }
    }, [missingKey])
    const readyKey = needs.filter(plugin => loaded[plugin]).join(',')
    const plugins = useMemo(() => {
        const ready = Object.fromEntries(readyKey ? readyKey.split(',').map(plugin => [plugin, loaded[plugin as HeavyPlugin]]) : [])
        return { cjk, ...ready, ...extra } as PluginConfig
    }, [readyKey, extra])
    return { plugins, key: readyKey }
}
