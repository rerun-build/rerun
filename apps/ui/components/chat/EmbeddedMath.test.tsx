// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { EmbeddedMath } from './EmbeddedMath'

let root: Root | null = null
const posted: unknown[] = []

async function show(handed: unknown): Promise<HTMLElement> {
    window.rerunMath = handed
    window.ReactNativeWebView = { postMessage: (message: string) => posted.push(JSON.parse(message)) }
    const host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    await act(async () => root!.render(createElement(EmbeddedMath)))
    return host
}

afterEach(() => {
    act(() => root?.unmount())
    root = null
    posted.length = 0
    document.body.innerHTML = ''
    vi.restoreAllMocks()
})

describe('EmbeddedMath', () => {
    it('draws the formula the app hands over, in its theme', async () => {
        const host = await show({ source: '\\int_0^1 x^2\\,dx', theme: 'dark' })
        expect(host.querySelector('.katex-display')).not.toBeNull()
        expect(host.querySelector('main')?.className).toBe('dark')
        expect(posted).not.toContainEqual({ kind: 'failed' })
    })

    it('tells the app it cannot draw a formula KaTeX does not read', async () => {
        const host = await show({ source: '\\frac{1}{', theme: 'light' })
        expect(host.querySelector('.katex')).toBeNull()
        expect(posted).toContainEqual({ kind: 'failed' })
    })

    it('tells the app it cannot draw when nothing was handed over', async () => {
        await show(undefined)
        expect(posted).toContainEqual({ kind: 'failed' })
    })
})
