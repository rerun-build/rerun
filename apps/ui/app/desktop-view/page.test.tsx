// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import DesktopView from '@/app/desktop-view/page'

const viewer = vi.hoisted(() => ({ end: (_reached: boolean) => {} }))

vi.mock('@/components/desktop/DesktopViewer', () => ({
    DesktopViewer: ({ onDisconnect }: { onDisconnect: (reached: boolean) => void }) => {
        viewer.end = onDisconnect
        return null
    },
}))

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    window.location.hash = `#socket=${encodeURIComponent('wss://hub.test/desktop')}&mode=drive`
})

afterEach(() => {
    delete window.ReactNativeWebView
    window.location.hash = ''
})

describe('the viewer page of the mobile app', () => {
    // Shipped builds only know `disconnected`: a type of its own would leave them waiting for ever.
    it('tells a screen that never came from one that was lost, under the type every build knows', async () => {
        const told: unknown[] = []
        window.ReactNativeWebView = { postMessage: message => told.push(JSON.parse(message)) }
        const root = createRoot(document.createElement('div'))
        await act(async () => root.render(createElement(DesktopView)))

        viewer.end(false)
        viewer.end(true)
        expect(told).toEqual([
            { type: 'disconnected', reached: false },
            { type: 'disconnected', reached: true },
        ])
        act(() => root.unmount())
    })
})
