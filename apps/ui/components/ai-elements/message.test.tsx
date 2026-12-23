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

    it('draws a $$ formula alone on its line as a block, one within a sentence inline', async () => {
        const host = await show(['The area is', '', '$$\\int_0^1 x^2\\,dx$$', '', 'and $$y^2$$ is inline.'].join('\n'))
        await vi.waitFor(() => expect(host.querySelectorAll('.katex')).toHaveLength(2), { timeout: 4000 })
        expect(host.querySelectorAll('.katex-display')).toHaveLength(1)
        expect(host.textContent).toContain('and ')
    }, 10_000)

    it('renders a formula written inline between single dollars', async () => {
        const host = await show('The energy is $E=mc^2$ at rest.')
        await vi.waitFor(() => expect(host.querySelector('.katex')).not.toBeNull(), { timeout: 4000 })
        expect(host.textContent).toContain('The energy is')
        expect(host.textContent).not.toContain('$E=mc^2$')
    }, 10_000)

    it('keeps prices as dollars beside a formula, bold included', async () => {
        const host = await show('It costs $5 or **$10** a month, and $x^2$ grows. From $5 to $10: $$y^2$$')
        await vi.waitFor(() => expect(host.querySelectorAll('.katex')).toHaveLength(2), { timeout: 4000 })
        expect(host.textContent).toContain('It costs $5 or $10 a month')
        expect(host.textContent).toContain('From $5 to $10')
        expect(host.querySelector('[data-streamdown="strong"]')?.textContent).toBe('$10')
    }, 10_000)

    it('leaves a formula KaTeX cannot read as its source', async () => {
        const host = await show('Broken: $\\frac{1}{$ and fine: $a+b$.')
        await vi.waitFor(() => expect(host.querySelector('.katex')).not.toBeNull(), { timeout: 4000 })
        expect(host.textContent).toContain('\\frac{1}{')
    }, 10_000)

    it('keeps the dollars of a fence nested in a list as they are', async () => {
        const host = await show(['Area $x^2$.', '', '- Run:', '', '    ```bash', '    echo $HOME $USER', '    ```'].join('\n'))
        await vi.waitFor(() => expect(host.querySelector('.katex')).not.toBeNull(), { timeout: 4000 })
        expect(host.querySelector('pre')?.textContent).toContain('echo $HOME $USER')
        expect(host.querySelector('pre')?.textContent).not.toContain('\\$')
    }, 10_000)

    it('keeps a $$ formula alone on its line inside its list item', async () => {
        const host = await show(['1. Compute:', '   $$x^2$$', '2. Then next'].join('\n'))
        await vi.waitFor(() => expect(host.querySelector('.katex-display')).not.toBeNull(), { timeout: 4000 })
        expect(host.querySelector('li .katex-display')).not.toBeNull()
        expect(host.querySelectorAll('ol')).toHaveLength(1)
    }, 10_000)

    it('draws a $…$ formula that holds an escaped dollar', async () => {
        const host = await show(String.raw`The price is $P = \$100$ flat.`)
        await vi.waitFor(() => expect(host.querySelector('.katex')).not.toBeNull(), { timeout: 4000 })
        expect(host.querySelector('.katex-error')).toBeNull()
        expect(host.querySelector('.katex-display')).toBeNull()
        expect(host.textContent).toContain('flat.')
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
