// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'

import { placeBesideChat } from './placement'

const box = (left: number, top: number, right: number, bottom: number) => new DOMRect(left, top, right - left, bottom - top)

function chat(surface: DOMRect, footerTop: number, dir = 'ltr') {
    document.body.innerHTML = `<div data-shell-surface style="direction:${dir}"><button></button><div data-slot="chat-footer"></div></div>`
    const element = document.body.querySelector<HTMLElement>('[data-shell-surface]')!
    element.getBoundingClientRect = () => surface
    element.querySelector<HTMLElement>('[data-slot]')!.getBoundingClientRect = () => box(surface.left, footerTop, surface.right, surface.bottom)
    return element.querySelector('button')!
}

function screen(width: number, height: number) {
    Object.assign(window, { innerWidth: width, innerHeight: height })
}

afterEach(() => void (document.body.innerHTML = ''))

describe('placeBesideChat', () => {
    it('sits beside the panel of a coworker when the board leaves the room', () => {
        screen(1440, 900)
        const { offset, size } = placeBesideChat({ from: chat(box(800, 8, 1432, 892), 760), slot: 0, narrow: false })
        expect(offset.x + size!.width).toBeLessThan(800)
        expect(size).toEqual({ width: 480, height: 640 })
    })

    it('covers the far side of a wide chat and stops above its composer', () => {
        screen(1440, 900)
        const { offset, size } = placeBesideChat({ from: chat(box(288, 48, 1432, 892), 760), slot: 0, narrow: false })
        expect(offset.x + size!.width).toBe(1420)
        expect(offset.y + size!.height).toBeLessThan(760)
    })

    it('covers the left side where the language reads from the right', () => {
        screen(1440, 900)
        const { offset } = placeBesideChat({ from: chat(box(8, 48, 1152, 892), 760, 'rtl'), slot: 0, narrow: false })
        expect(offset.x).toBe(20)
    })

    it('leaves the lower half of a narrow chat readable', () => {
        screen(768, 1000)
        const { size } = placeBesideChat({ from: chat(box(200, 48, 760, 992), 860), slot: 0, narrow: false })
        expect(size!.height).toBeLessThan(420)
    })

    it('folds a step away from the pill of a link, and takes the width of a phone', () => {
        screen(1440, 900)
        const first = placeBesideChat({ from: null, slot: 0, narrow: false }).pill!
        const second = placeBesideChat({ from: null, slot: 1, narrow: false }).pill!
        expect([second.x - first.x, second.y - first.y]).toEqual([32, -32])
        expect(placeBesideChat({ from: null, slot: 1, narrow: true })).toEqual({ offset: { x: 0, y: 32 } })
    })
})
