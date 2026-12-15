// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

// The heavy markdown plugins load the first time a message has what they render (RER perf stack):
// what a message shows must stay what it showed when they were bundled with the chat.
const loaded = vi.hoisted(() => ({ code: 0, math: 0, mermaid: 0 }))
vi.mock('@streamdown/code', async importOriginal => {
    loaded.code++
    return importOriginal()
})
vi.mock('@streamdown/math', async importOriginal => {
    loaded.math++
    return importOriginal()
})
vi.mock('@streamdown/mermaid', async () => {
    loaded.mermaid++
    return { mermaid: { name: 'mermaid', type: 'diagram', language: 'mermaid', getMermaid: () => ({ initialize: () => {}, render: async () => ({ svg: '<svg data-test="diagram"></svg>' }) }) } }
})

const { MessageResponse } = await import('./message')

let root: Root | null = null

async function show(markdown: string): Promise<HTMLElement> {
    const host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    await act(async () => root!.render(createElement(MessageResponse, null, markdown)))
    return host
}

afterEach(() => {
    act(() => root?.unmount())
    root = null
    document.body.innerHTML = ''
})

describe('MessageResponse', () => {
    it('renders plain text without loading any heavy plugin', async () => {
        const host = await show('A plain answer, with **bold** and `inline code`.')
        expect(host.textContent).toContain('A plain answer')
        expect(loaded).toEqual({ code: 0, math: 0, mermaid: 0 })
    })

    it('loads KaTeX for a formula and renders it once it has loaded', async () => {
        const host = await show('The rate is $$\\frac{a}{b}$$ today.')
        await vi.waitFor(() => expect(host.querySelector('.katex')).not.toBeNull(), { timeout: 4000 })
        expect(loaded.math).toBe(1)
    }, 10_000)

    it('loads the highlighter for a fenced block, and Mermaid only for a diagram', async () => {
        const host = await show(['```ts', 'const answer = 42', '```'].join('\n'))
        // Highlighted once Shiki is in: the block is drawn again rather than kept as plain text.
        await vi.waitFor(() => expect(host.querySelector('[data-streamdown="code-block"]')).not.toBeNull(), { timeout: 4000 })
        expect(loaded.code).toBe(1)
        expect(host.textContent).toContain('const answer = 42')
        expect(loaded.mermaid).toBe(0)
        await show(['```mermaid', 'graph LR', '  A --> B', '```'].join('\n'))
        await vi.waitFor(() => expect(loaded.mermaid).toBe(1), { timeout: 4000 })
    }, 10_000)
})
