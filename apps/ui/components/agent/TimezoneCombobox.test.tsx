// @vitest-environment happy-dom
import { NextIntlClientProvider } from 'next-intl'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import messages from '@rerun/i18n/messages/en/agent.json'

import { TimezoneCombobox } from './TimezoneCombobox'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    Element.prototype.scrollIntoView ??= () => {}
    vi.spyOn(Intl, 'supportedValuesOf').mockReturnValue(['Asia/Calcutta', 'Europe/Paris'])
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(() => {
    act(() => root.unmount())
    container.remove()
    vi.restoreAllMocks()
})

it('finds a zone by its former name and saves the current one', async () => {
    const onChange = vi.fn()
    await act(async () =>
        root.render(
            <NextIntlClientProvider locale="en" messages={{ agent: messages }}>
                <TimezoneCombobox value="Europe/Paris" onChange={onChange} />
            </NextIntlClientProvider>
        )
    )
    await act(async () => container.querySelector('button')!.click())

    const search = document.querySelector<HTMLInputElement>('input')!
    await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'Calcutta')
        search.dispatchEvent(new Event('input', { bubbles: true }))
    })
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')]
    expect(options.map(option => option.textContent)).toEqual(['Asia/Kolkata'])

    await act(async () => options[0].click())
    expect(onChange).toHaveBeenCalledWith('Asia/Kolkata')
})
