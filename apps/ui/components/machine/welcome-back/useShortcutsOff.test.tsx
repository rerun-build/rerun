// @vitest-environment happy-dom
import { act, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'

import { useShortcutsOff } from './useShortcutsOff'

const heard = vi.fn()

function App() {
    useEffect(() => {
        window.addEventListener('keydown', heard, true)
        return () => window.removeEventListener('keydown', heard, true)
    }, [])
    return null
}

function Frame({ off }: { off: boolean }) {
    useShortcutsOff(off)
    return <App />
}

const press = (key: string) => {
    const event = new KeyboardEvent('keydown', { key, metaKey: key !== 'Escape', bubbles: true, cancelable: true })
    document.body.dispatchEvent(event)
    return event
}

afterEach(() => heard.mockClear())

it('keeps the shortcuts of the app quiet while off, and gives them back', () => {
    const root = createRoot(document.createElement('div'))
    act(() => root.render(<Frame off />))
    expect(press('k').defaultPrevented).toBe(false)
    expect(press('Escape').defaultPrevented).toBe(true)
    expect(heard).not.toHaveBeenCalled()

    act(() => root.render(<Frame off={false} />))
    press('k')
    expect(heard).toHaveBeenCalledTimes(1)
    act(() => root.unmount())
})
