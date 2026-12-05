// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest'
import { CustomHeadersSettings } from './CustomHeadersSettings'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

type OnKeys = (change: { set?: Record<string, string>; remove?: string[] }) => Promise<string | null>

function render(stored: string[], onKeys: Mock<OnKeys> = vi.fn<OnKeys>(async () => null)) {
    act(() => root.render(createElement(CustomHeadersSettings, { id: 'cnx', stored, onKeys })))
    return onKeys
}

function type(input: HTMLInputElement, value: string) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    act(() => {
        setter.call(input, value)
        input.dispatchEvent(new Event('input', { bubbles: true }))
    })
}

const input = (id: string) => container.querySelector<HTMLInputElement>(`#${id}`)!
const blur = async (element: HTMLInputElement) => {
    await act(async () => {
        element.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    })
}

describe('CustomHeadersSettings', () => {
    it('shows a stored header by its name, never with its value', () => {
        render(['CF-Access-Client-Id'])
        expect(input('custom-headers-cnx-name-0').value).toBe('CF-Access-Client-Id')
        expect(input('custom-headers-cnx-name-0').readOnly).toBe(true)
        expect(input('custom-headers-cnx-value-0').value).toBe('')
        expect(input('custom-headers-cnx-value-0').type).toBe('password')
    })

    it('replaces the value of a stored header when one is typed', async () => {
        const onKeys = render(['CF-Access-Client-Secret'])
        type(input('custom-headers-cnx-value-0'), 'new-secret')
        await blur(input('custom-headers-cnx-value-0'))
        expect(onKeys).toHaveBeenCalledWith({ set: { 'CUSTOM_HEADER_CF-Access-Client-Secret': 'new-secret' } })
        expect(input('custom-headers-cnx-value-0').value).toBe('')
    })

    it('saves a new line once it has a name and a value, and not before', async () => {
        const onKeys = render([])
        const add = [...container.querySelectorAll('button')].find(button => button.textContent === 'Add headers')!
        act(() => add.click())
        type(input('custom-headers-cnx-name-0'), 'CF-Access-Client-Id')
        await blur(input('custom-headers-cnx-name-0'))
        expect(onKeys).not.toHaveBeenCalled()
        type(input('custom-headers-cnx-value-0'), 'id.access')
        await blur(input('custom-headers-cnx-value-0'))
        expect(onKeys).toHaveBeenCalledWith({ set: { 'CUSTOM_HEADER_CF-Access-Client-Id': 'id.access' } })
    })

    it('refuses a name no request could carry without asking the machine', async () => {
        const onKeys = render([])
        act(() => [...container.querySelectorAll('button')].find(button => button.textContent === 'Add headers')!.click())
        type(input('custom-headers-cnx-name-0'), 'Host')
        type(input('custom-headers-cnx-value-0'), 'x')
        await blur(input('custom-headers-cnx-value-0'))
        expect(onKeys).not.toHaveBeenCalled()
        expect(container.querySelector('.text-destructive')).not.toBeNull()
    })

    it('keeps a line being typed when the machine lists the header saved before it', async () => {
        const onKeys = render([])
        const add = () => act(() => [...container.querySelectorAll('button')].find(button => button.textContent?.startsWith('Add'))!.click())
        add()
        type(input('custom-headers-cnx-name-0'), 'CF-Access-Client-Id')
        type(input('custom-headers-cnx-value-0'), 'id.access')
        await blur(input('custom-headers-cnx-value-0'))
        add()
        type(input('custom-headers-cnx-name-1'), 'CF-Access-Client-Secret')
        render(['CF-Access-Client-Id'], onKeys)
        expect(input('custom-headers-cnx-name-0').readOnly).toBe(true)
        expect(input('custom-headers-cnx-value-0').value).toBe('')
        expect(input('custom-headers-cnx-name-1').value).toBe('CF-Access-Client-Secret')
        expect(input('custom-headers-cnx-name-1').readOnly).toBe(false)
    })

    it('saves a second line completed while the first one is still being saved', async () => {
        let release: (value: string | null) => void = () => {}
        const onKeys = vi.fn<OnKeys>(change => (change.set?.['CUSTOM_HEADER_CF-Access-Client-Id'] ? new Promise<string | null>(resolve => (release = resolve)) : Promise.resolve(null)))
        render([], onKeys)
        const add = () => act(() => [...container.querySelectorAll('button')].find(button => button.textContent?.startsWith('Add'))!.click())
        add()
        type(input('custom-headers-cnx-name-0'), 'CF-Access-Client-Id')
        type(input('custom-headers-cnx-value-0'), 'id.access')
        await blur(input('custom-headers-cnx-value-0'))
        add()
        type(input('custom-headers-cnx-name-1'), 'CF-Access-Client-Secret')
        type(input('custom-headers-cnx-value-1'), 'secret')
        await blur(input('custom-headers-cnx-value-1'))
        expect(onKeys).toHaveBeenCalledWith({ set: { 'CUSTOM_HEADER_CF-Access-Client-Secret': 'secret' } })
        await act(async () => release(null))
    })

    it('refuses a new line that takes the name of a stored header, so its secret is not replaced unseen', async () => {
        const onKeys = render(['CF-Access-Client-Id'])
        act(() => [...container.querySelectorAll('button')].find(button => button.textContent === 'Add a header')!.click())
        type(input('custom-headers-cnx-name-1'), 'CF-Access-Client-Id')
        type(input('custom-headers-cnx-value-1'), 'other')
        await blur(input('custom-headers-cnx-value-1'))
        expect(onKeys).not.toHaveBeenCalled()
        expect(container.querySelector('.text-destructive')).not.toBeNull()
    })

    it('refuses a value fetch could not send, such as a pasted curly quote', async () => {
        const onKeys = render(['CF-Access-Client-Secret'])
        type(input('custom-headers-cnx-value-0'), 'abc’def')
        await blur(input('custom-headers-cnx-value-0'))
        expect(onKeys).not.toHaveBeenCalled()
    })
})
