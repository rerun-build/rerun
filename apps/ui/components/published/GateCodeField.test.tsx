// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))

const { GateCodeField } = await import('./GateCodeField')

let container: HTMLDivElement
let root: Root
let posted: string[]

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    posted = []
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
})

// Stands for the browser: a submit nobody prevented is a POST that leaves.
function Gate() {
    return createElement(
        'form',
        {
            onSubmit: (event: SubmitEvent) => {
                if (!event.defaultPrevented) posted.push(String(new FormData(event.target as HTMLFormElement).get('code')))
                event.preventDefault()
            },
        },
        createElement(GateCodeField),
        createElement('button', { type: 'submit' }, 'Open'),
    )
}

async function typeCode(code: string) {
    const input = container.querySelector('input[name="code"]') as HTMLInputElement
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    for (let length = 1; length <= code.length; length++) {
        await act(async () => {
            setValue.call(input, code.slice(0, length))
            input.dispatchEvent(new Event('input', { bubbles: true }))
        })
    }
    await act(async () => new Promise(resolve => setTimeout(resolve, 20)))
}

const clickOpen = () => act(async () => (container.querySelector('button') as HTMLButtonElement).click())

describe('GateCodeField', () => {
    it('sends the code once, even when Open is clicked right after the sixth digit (RER-1416)', async () => {
        await act(async () => root.render(createElement(Gate)))
        await typeCode('482913')
        expect(posted).toEqual(['482913'])
        await clickOpen()
        expect(posted).toEqual(['482913'])
    })

    it('sends again once the page comes back from the back-forward cache', async () => {
        await act(async () => root.render(createElement(Gate)))
        await typeCode('482913')
        await act(async () => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })))
        await clickOpen()
        expect(posted).toEqual(['482913', '482913'])
    })
})
