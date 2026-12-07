import { describe, expect, it } from 'vitest'

import { clampListHeight, heightAfterResizeKey, isResizeKey, LIST_MAX_HEIGHT, LIST_MIN_HEIGHT, listMaxHeightFor } from './list-height'

const TALL_WINDOW = 1200

describe('clampListHeight', () => {
    it('keeps a height between the floor and the ceiling', () => {
        expect(clampListHeight(300, TALL_WINDOW)).toBe(300)
        expect(clampListHeight(40, TALL_WINDOW)).toBe(LIST_MIN_HEIGHT)
        expect(clampListHeight(2000, TALL_WINDOW)).toBe(LIST_MAX_HEIGHT)
    })

    it('leaves the card around the list inside a short window', () => {
        expect(clampListHeight(500, 700)).toBe(476)
    })
})

describe('heightAfterResizeKey', () => {
    it('grows the list one step up and shrinks it one step down', () => {
        expect(heightAfterResizeKey(300, 'ArrowUp', TALL_WINDOW)).toBe(332)
        expect(heightAfterResizeKey(300, 'ArrowDown', TALL_WINDOW)).toBe(268)
    })

    it('stops at the floor and the ceiling', () => {
        expect(heightAfterResizeKey(LIST_MIN_HEIGHT, 'ArrowDown', TALL_WINDOW)).toBe(LIST_MIN_HEIGHT)
        expect(heightAfterResizeKey(LIST_MAX_HEIGHT, 'ArrowUp', TALL_WINDOW)).toBe(LIST_MAX_HEIGHT)
    })
})

describe('isResizeKey', () => {
    it('only takes the vertical arrows', () => {
        expect(isResizeKey('ArrowUp')).toBe(true)
        expect(isResizeKey('ArrowDown')).toBe(true)
        expect(isResizeKey('ArrowLeft')).toBe(false)
        expect(isResizeKey('Enter')).toBe(false)
    })
})

describe('listMaxHeightFor', () => {
    it('falls back to the default until the list is resized', () => {
        expect(listMaxHeightFor(null, 'min(22rem, 50dvh)')).toBe('min(22rem, 50dvh)')
    })

    it('bounds a chosen height by the floor, the ceiling and the window', () => {
        expect(listMaxHeightFor(400, 'min(22rem, 50dvh)')).toBe('clamp(160px, 400px, min(576px, calc(100dvh - 224px)))')
    })
})
