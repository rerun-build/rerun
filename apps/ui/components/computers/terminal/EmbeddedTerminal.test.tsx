// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EmbeddedTerminal } from './EmbeddedTerminal'
import type { ConnectTerminal } from './types'

const view = vi.hoisted(() => ({ props: null as { kind: string; title: string; connect: ConnectTerminal } | null }))
vi.mock('./TerminalView', () => ({
    TerminalView: (props: NonNullable<typeof view.props>) => {
        view.props = props
        return null
    },
}))

let told: { kind: string; id: number }[]

beforeEach(async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    told = []
    view.props = null
    window.ReactNativeWebView = { postMessage: message => told.push(JSON.parse(message)) }
    window.rerunTerminal = { kind: 'shell', title: 'Studio PC' }
    await act(async () => createRoot(document.createElement('div')).render(createElement(EmbeddedTerminal, { theme: 'dark' })))
})
afterEach(() => {
    delete window.ReactNativeWebView
    delete window.rerunTerminal
})

describe('the terminal page of the mobile app', () => {
    it('asks the app for the socket of each opening', async () => {
        expect(view.props).toMatchObject({ kind: 'shell', title: 'Studio PC' })
        const first = view.props!.connect()
        const second = view.props!.connect()
        expect(told).toEqual([{ kind: 'connect', id: 1 }, { kind: 'connect', id: 2 }])
        window.rerunTerminalAnswer!({ id: 2, socketUrl: 'wss://host.test/two' })
        window.rerunTerminalAnswer!({ id: 1, error: 'The computer is offline', denied: false })
        expect(await second).toEqual({ ok: true, socketUrl: 'wss://host.test/two' })
        expect(await first).toMatchObject({ ok: false, error: 'The computer is offline', denied: undefined })
    })
})
