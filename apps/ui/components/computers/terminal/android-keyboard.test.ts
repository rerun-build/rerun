// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { keystrokesBetween, readAndroidKeyboard } from './android-keyboard'

const BACKSPACE = '\x7f'

describe('keystrokesBetween', () => {
    it('types what was added, and takes back what was replaced', () => {
        expect(keystrokesBetween('ech', 'echo')).toBe('o')
        expect(keystrokesBetween('echo', 'ech')).toBe(BACKSPACE)
        expect(keystrokesBetween('git stauts', 'git status')).toBe(`${BACKSPACE.repeat(3)}tus`)
        expect(keystrokesBetween('ls', 'ls')).toBe('')
    })

    it('takes an emoji back in one go and sends a line break as Enter', () => {
        expect(keystrokesBetween('a🎉', 'a')).toBe(BACKSPACE)
        expect(keystrokesBetween('', 'ls\n')).toBe('ls\r')
    })
})

describe('readAndroidKeyboard', () => {
    let shell: string
    let seenByXterm: string[]
    let keyboard: ReturnType<typeof readAndroidKeyboard>
    let field: HTMLTextAreaElement

    beforeEach(() => {
        shell = ''
        seenByXterm = []
        const parent = document.createElement('div')
        field = document.createElement('textarea')
        parent.append(field)
        document.body.append(parent)
        for (const name of ['keydown', 'compositionstart', 'input']) field.addEventListener(name, () => seenByXterm.push(name), true)
        keyboard = readAndroidKeyboard(parent, field, data => (shell += data))
    })
    afterEach(() => {
        keyboard.stop()
        document.body.replaceChildren()
    })

    const press = (key: string, keyCode: number) => {
        const event = new KeyboardEvent('keydown', { key, bubbles: true })
        Object.defineProperty(event, 'keyCode', { value: keyCode })
        field.dispatchEvent(event)
    }
    const edit = (value: string) => {
        press('Unidentified', 229)
        field.dispatchEvent(new Event('beforeinput', { bubbles: true }))
        field.value = value
        field.dispatchEvent(new Event('input', { bubbles: true }))
    }

    it('sends every letter once, however fast they come', () => {
        const line = 'echo sum-$((40+2))'
        field.dispatchEvent(new Event('compositionstart', { bubbles: true }))
        for (let end = 1; end <= line.length; end++) edit(line.slice(0, end))
        expect(shell).toBe(line)
        expect(seenByXterm).toEqual([])
    })

    it('leaves a named key to xterm, which empties the field on Enter', () => {
        edit('ls')
        press('Enter', 13)
        field.value = ''
        edit('p')
        expect(seenByXterm).toEqual(['keydown'])
        expect(shell).toBe('lsp')
    })

    it('starts from an empty field once the line changed without it', () => {
        edit('ec')
        keyboard.forget()
        edit('x')
        expect(shell).toBe('ecx')
    })
})
