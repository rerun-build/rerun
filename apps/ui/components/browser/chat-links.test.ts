// @vitest-environment happy-dom
import { DESKTOP_SHELL_API_VERSION } from '@rerun/contracts'
import type { MouseEvent } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setLinkTarget } from '@/lib/browser/link-target'
import { useBrowserWindowsStore } from '@/stores/browser-windows.store'

import { openChatLinkInRerun } from './chat-links'

function clickOn(href: string, init: Partial<Pick<MouseEvent<HTMLElement>, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>> = {}) {
    const anchor = document.createElement('a')
    anchor.href = href
    anchor.textContent = ' Rent control '
    const label = document.createElement('span')
    anchor.append(label)
    document.body.append(anchor)
    const preventDefault = vi.fn()
    const event = { target: label, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, defaultPrevented: false, preventDefault, ...init } as unknown as MouseEvent<HTMLElement>
    openChatLinkInRerun(event)
    return preventDefault
}

beforeEach(() => useBrowserWindowsStore.setState({ windows: [], topZ: 0 }))
afterEach(() => {
    setLinkTarget('browser')
    document.body.innerHTML = ''
    delete window.rerunShell
})

describe('openChatLinkInRerun', () => {
    it('leaves links to a new tab by default', () => {
        expect(clickOn('https://example.com/rents')).not.toHaveBeenCalled()
        expect(useBrowserWindowsStore.getState().windows).toHaveLength(0)
    })

    it('opens a link in a window once the person chose Rerun', () => {
        setLinkTarget('app')
        expect(clickOn('https://example.com/rents')).toHaveBeenCalled()
        expect(useBrowserWindowsStore.getState().windows[0]).toMatchObject({ kind: 'link', url: 'https://example.com/rents', title: 'Rent control' })
    })

    it('keeps the new tab for a click with a modifier, a link of the app and the desktop app', () => {
        setLinkTarget('app')
        expect(clickOn('https://example.com/rents', { metaKey: true })).not.toHaveBeenCalled()
        expect(clickOn('https://example.com/rents', { button: 1 })).not.toHaveBeenCalled()
        expect(clickOn(`${window.location.origin}/files`)).not.toHaveBeenCalled()
        window.rerunShell = { apiVersion: DESKTOP_SHELL_API_VERSION, capabilities: [] } as unknown as typeof window.rerunShell
        expect(clickOn('https://example.com/rents')).not.toHaveBeenCalled()
        expect(useBrowserWindowsStore.getState().windows).toHaveLength(0)
    })
})
