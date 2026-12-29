// @vitest-environment happy-dom
import { act, createElement, createRef, type RefObject, StrictMode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ScrambleText } from './ScrambleText'
import { setReduceMotion } from './use-prefers-reduced-motion'

let host: HTMLDivElement
let root: Root
let frames: Map<number, FrameRequestCallback>
let now: number

const show = (props: { text: string; shown?: RefObject<string | null>; readKey?: number }) => act(() => root.render(createElement(ScrambleText, props)))
const clear = () => act(() => root.render(null))
const letters = () => host.querySelector('[aria-hidden]')?.textContent ?? null
const spoken = () => host.querySelector('.sr-only')?.textContent ?? host.textContent

function tick() {
    now += 30
    const due = [...frames.values()]
    frames.clear()
    act(() => due.forEach(frame => frame(now)))
}

function finish() {
    for (let i = 0; i < 1000 && frames.size > 0; i++) tick()
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    frames = new Map()
    now = 1000
    let id = 0
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => {
        frames.set(++id, frame)
        return id
    })
    vi.stubGlobal('cancelAnimationFrame', (cancelled: number) => frames.delete(cancelled))
    host = document.createElement('div')
    root = createRoot(host)
})

afterEach(() => {
    act(() => root.unmount())
    setReduceMotion(false)
    vi.unstubAllGlobals()
})

describe('ScrambleText', () => {
    it('is simply there at first, on the server too', () => {
        show({ text: 'Quarterly review' })
        expect(host.innerHTML).toBe(renderToString(createElement(ScrambleText, { text: 'Quarterly review' })))
        expect(host.textContent).toBe('Quarterly review')
        expect(frames.size).toBe(0)
    })

    it('starts from the old text, says the new one all along, and ends on it alone', () => {
        show({ text: 'Quarterly review' })
        show({ text: 'Pipeline' })
        expect(letters()).toBe('Quarterly review')
        tick()
        expect(letters()).not.toBe('Quarterly review')
        expect(spoken()).toBe('Pipeline')
        finish()
        expect(letters()).toBeNull()
        expect(host.textContent).toBe('Pipeline')
    })

    it('goes on from the letters on screen when it changes again', () => {
        show({ text: 'Quarterly review' })
        show({ text: 'Pipeline' })
        tick()
        tick()
        const midway = letters()
        show({ text: 'Bakeries in Lyon' })
        expect(letters()).toBe(midway)
        finish()
        expect(host.textContent).toBe('Bakeries in Lyon')
    })

    it('plays as it comes back when its parent saw another text, and not for the same one', () => {
        const shown = createRef<string>() as RefObject<string | null>
        show({ text: 'Quarterly review', shown })
        clear()
        show({ text: 'Quarterly review', shown })
        expect(letters()).toBeNull()
        clear()
        show({ text: 'Pipeline', shown })
        expect(letters()).toBe('Quarterly review')
    })

    it('plays as it comes back in strict mode, which runs its effect twice', () => {
        const shown: RefObject<string | null> = { current: 'Quarterly review' }
        act(() => root.render(createElement(StrictMode, null, createElement(ScrambleText, { text: 'Pipeline', shown }))))
        expect(letters()).toBe('Quarterly review')
        finish()
        expect(host.textContent).toBe('Pipeline')
    })

    it('is simply there when the text was read again, and plays for the next change', () => {
        show({ text: 'New conversation', readKey: 0 })
        show({ text: 'Quarterly review', readKey: 1 })
        expect(letters()).toBeNull()
        expect(host.textContent).toBe('Quarterly review')
        show({ text: 'Pipeline', readKey: 1 })
        expect(letters()).toBe('Quarterly review')
    })

    it('changes at once with less motion', () => {
        setReduceMotion(true)
        show({ text: 'Quarterly review' })
        show({ text: 'Pipeline' })
        expect(letters()).toBeNull()
        expect(host.textContent).toBe('Pipeline')
        expect(frames.size).toBe(0)
    })
})
