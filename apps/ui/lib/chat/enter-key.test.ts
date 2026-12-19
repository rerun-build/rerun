// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'

import { isComposerSendKey, readEnterKey, setEnterKey } from './enter-key'

const enter = { key: 'Enter', metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, nativeEvent: { isComposing: false } }

describe('isComposerSendKey', () => {
    it.each([
        ['Enter alone', {}],
        ['⌘↵', { metaKey: true }],
        ['Ctrl+↵', { ctrlKey: true }],
    ])('sends on %s when Enter sends', (_label, override) => {
        expect(isComposerSendKey({ ...enter, ...override }, 'send')).toBe(true)
    })

    it.each([
        ['⇧↵', { shiftKey: true }],
        ['an IME composition', { nativeEvent: { isComposing: true } }],
        ['another key', { key: 'a' }],
    ])('leaves %s to the field when Enter sends', (_label, override) => {
        expect(isComposerSendKey({ ...enter, ...override }, 'send')).toBe(false)
    })

    it.each([
        ['⌘↵', { metaKey: true }],
        ['Ctrl+↵', { ctrlKey: true }],
    ])('sends on %s when Enter starts a new line', (_label, override) => {
        expect(isComposerSendKey({ ...enter, ...override }, 'newline')).toBe(true)
    })

    it.each([
        ['Enter alone', {}],
        ['⇧↵', { shiftKey: true }],
        ['⌘⇧↵', { metaKey: true, shiftKey: true }],
        ['⌘⌥↵', { metaKey: true, altKey: true }],
        ['⌘↵ in an IME composition', { metaKey: true, nativeEvent: { isComposing: true } }],
    ])('leaves %s to the field when Enter starts a new line', (_label, override) => {
        expect(isComposerSendKey({ ...enter, ...override }, 'newline')).toBe(false)
    })
})

describe('the Enter key preference', () => {
    afterEach(() => localStorage.clear())

    it('sends by default', () => {
        expect(readEnterKey()).toBe('send')
    })

    it('keeps a new line on this device, and forgets it once back to the default', () => {
        setEnterKey('newline')
        expect(readEnterKey()).toBe('newline')
        setEnterKey('send')
        expect(readEnterKey()).toBe('send')
        expect(localStorage.length).toBe(0)
    })
})
