'use client'

import { cjk } from '@streamdown/cjk'
import { bestEffort, hasInlineMath, readInlineMath } from '@rerun/contracts'
import { useEffect, useMemo, useState } from 'react'
import type { PluginConfig } from 'streamdown'

// Shiki, KaTeX and Mermaid weigh more than the rest of the chat together, and most messages need none
// of them: each is loaded the first time a message has what it renders, then kept for every message.
type HeavyPlugin = 'code' | 'math' | 'mermaid'

const LOADERS: Record<HeavyPlugin, () => Promise<unknown>> = {
    code: () => import('@streamdown/code').then(module => module.code),
    // KaTeX draws nothing readable without its stylesheet: it comes in with the plugin.
    math: () => Promise.all([import('@streamdown/math'), import('./katex-styles')]).then(([module]) => module.createMathPlugin({ singleDollarTextMath: true })),
    // Mermaid itself keeps its own config, `securityLevel: 'strict'` included.
    mermaid: () => import('@streamdown/mermaid').then(module => module.mermaid),
}

const loaded: Partial<Record<HeavyPlugin, unknown>> = {}
const loading: Partial<Record<HeavyPlugin, Promise<void>>> = {}

// What a markdown text asks for: a fenced block (highlighted by `code`), a Mermaid block, `$$` or `$…$` math.
function heavyPluginsFor(markdown: string): HeavyPlugin[] {
    const needs: HeavyPlugin[] = []
    if (/^\s{0,3}(```|~~~)/m.test(markdown)) needs.push('code')
    if (/^\s{0,3}(```|~~~)\s*mermaid\b/im.test(markdown)) needs.push('mermaid')
    if (markdown.includes('$$') || hasInlineMath(markdown)) needs.push('math')
    return needs
}

// A fence inside a list or a quote is indented or behind `>`: its dollars are code all the same.
const FENCE = /^[ \t>]*(`{3,}|~{3,})/
const ONE_LINE_DISPLAY_MATH = /^( *)\$\$(?=\S)((?:(?!\$\$).)*\S)\$\$\s*$/

function escapeLooseDollarsInLine(line: string): string {
    let out = ''
    let i = 0
    while (i < line.length) {
        const char = line[i]
        if (char === '\\') {
            out += line.slice(i, i + 2)
            i += 2
        } else if (char === '`') {
            const run = /^`+/.exec(line.slice(i))![0]
            const close = line.indexOf(run, i + run.length)
            const end = close === -1 ? i + run.length : close + run.length
            out += line.slice(i, end)
            i = end
        } else if (char === '$' && line[i + 1] === '$') {
            out += '$$'
            i += 2
        } else if (char === '$') {
            const formula = readInlineMath(line.slice(i))
            // remark-math closes a `$…$` on its first dollar, escaped or not: `$$…$$` closes only on `$$`.
            if (formula?.raw.includes('\\$')) out += `$$${formula.tex}$$`
            else out += formula ? formula.raw : '\\$'
            i += formula ? formula.raw.length : 1
        } else {
            out += char
            i += 1
        }
    }
    return out
}

// The text Streamdown parses once math is on, outside code:
// - remark-math reads any two dollars of a paragraph as a formula: every dollar that opens or closes
//   none (a price, `$5 and $10`) is escaped, so it stays a dollar;
// - a line that is only `$$…$$` is the formula block it reads as, as on the phone: remark-math takes
//   it for inline math unless its `$$` stand on their own lines.
function prepareMath(markdown: string): string {
    if (!markdown.includes('$')) return markdown
    let fence: string | null = null
    return markdown
        .split('\n')
        .map(line => {
            const marker = FENCE.exec(line)?.[1]
            if (fence) {
                if (marker && marker[0] === fence[0] && marker.length >= fence.length) fence = null
                return line
            }
            if (marker) {
                fence = marker
                return line
            }
            const display = ONE_LINE_DISPLAY_MATH.exec(line)
            if (display) {
                const [, indent, tex] = display
                return `${indent}$$\n${indent}${tex}\n${indent}$$`
            }
            return escapeLooseDollarsInLine(line)
        })
        .join('\n')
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
// with the plugins that landed, so the message is drawn anew with them. `markdown` is the text to hand
// Streamdown, made ready for math once math is on (`prepareMath`).
export function useStreamdownPlugins<Markdown>(markdown: Markdown, extra?: Pick<PluginConfig, 'renderers'>): { plugins: PluginConfig; key: string; markdown: Markdown | string } {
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
    const mathOn = typeof markdown === 'string' && Boolean(loaded.math) && needs.includes('math')
    const shown = useMemo(() => (mathOn ? prepareMath(markdown as string) : markdown), [mathOn, markdown])
    return { plugins, key: readyKey, markdown: shown }
}
