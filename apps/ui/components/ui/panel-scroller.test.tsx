// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { PanelScroller } from './panel-list'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
})

async function scrollTo(top: number, { box = 200, content = 600 } = {}) {
    const scroller = container.querySelector<HTMLElement>('.overflow-y-auto')!
    // happy-dom answers an empty padding, a browser a length.
    scroller.querySelector('div')!.style.padding = '12px'
    Object.defineProperties(scroller, { clientHeight: { configurable: true, value: box }, scrollHeight: { configurable: true, value: content } })
    await act(async () => {
        scroller.scrollTop = top
        scroller.dispatchEvent(new Event('scroll'))
    })
    return scroller.style.maskImage
}

describe('PanelScroller', () => {
    beforeEach(async () => act(async () => root.render(<PanelScroller className="space-y-6 p-4">rows</PanelScroller>)))

    it('fades only the side where content is left', async () => {
        const atTop = await scrollTo(0)
        expect(atTop).toMatch(/^linear-gradient\(to bottom, black, black calc\(100% - \d+px\), transparent\)$/)
        expect(await scrollTo(200)).toMatch(/^linear-gradient\(to bottom, transparent, black \d+px, black calc/)
        expect(await scrollTo(400)).toMatch(/^linear-gradient\(to bottom, transparent, black \d+px, black\)$/)
    })

    it('leaves content that fits untouched', async () => {
        expect(await scrollTo(0, { content: 200 })).toBe('')
    })

    it('lays the content out with the classes of the caller', () => {
        const content = container.querySelector('.overflow-y-auto > div')!
        expect(content.className).toContain('space-y-6')
        expect(content.className).toContain('p-4')
        expect(content.className).not.toContain('p-3')
    })
})
