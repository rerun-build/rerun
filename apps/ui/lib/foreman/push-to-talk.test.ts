// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { holdOnBoard, isTalkKey } from './push-to-talk'

const space = { code: 'Space', repeat: false, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false }

const keydown = (code: string, key: string) => new KeyboardEvent('keydown', { code, key })

afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
})

describe('isTalkKey', () => {
    it('takes Space', () => {
        expect(isTalkKey(space)).toBe(true)
    })

    it('leaves every other key alone', () => {
        expect(isTalkKey({ ...space, code: 'Enter' })).toBe(false)
    })

    it('starts once, not at every repeat of a held key', () => {
        expect(isTalkKey({ ...space, repeat: true })).toBe(false)
    })

    it('leaves a shortcut alone', () => {
        for (const modifier of ['metaKey', 'ctrlKey', 'altKey', 'shiftKey'] as const) expect(isTalkKey({ ...space, [modifier]: true })).toBe(false)
    })

    it('leaves a composition alone', () => {
        expect(isTalkKey({ ...space, isComposing: true })).toBe(false)
    })
})

describe('holdOnBoard', () => {
    it('takes Space pressed on the bare board', () => {
        expect(holdOnBoard(keydown('Space', ' '))).toBe(true)
    })

    it('leaves Space to whatever holds the focus', () => {
        const field = document.body.appendChild(document.createElement('textarea'))
        field.focus()
        expect(holdOnBoard(keydown('Space', ' '))).toBe(false)
    })

    it('stays out of the way of a dialog or a menu', () => {
        document.body.appendChild(document.createElement('div')).setAttribute('role', 'dialog')
        expect(holdOnBoard(keydown('Space', ' '))).toBe(false)
    })

    // RER-790: every key typed in a coworker's chat walked the whole page looking for an overlay,
    // a cost that grows with the conversation on screen.
    it('reads nothing of the page for a key that is not Space', () => {
        const scan = vi.spyOn(document, 'querySelector')
        expect(holdOnBoard(keydown('KeyA', 'a'))).toBe(false)
        expect(scan).not.toHaveBeenCalled()
    })

    it('does not look for an overlay while a field types the space', () => {
        const field = document.body.appendChild(document.createElement('textarea'))
        field.focus()
        const scan = vi.spyOn(document, 'querySelector')
        expect(holdOnBoard(keydown('Space', ' '))).toBe(false)
        expect(scan).not.toHaveBeenCalled()
    })
})
