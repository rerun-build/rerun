// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { useClientValue } from './use-client-value'

function Probe({ read }: { read: () => string }) {
    return createElement('span', null, useClientValue(read, 'server'))
}

describe('useClientValue', () => {
    it('renders the server value on the server, without reading the browser', () => {
        const read = vi.fn(() => 'browser')
        expect(renderToString(createElement(Probe, { read }))).toBe('<span>server</span>')
        expect(read).not.toHaveBeenCalled()
    })

    it('hydrates on the server value, then shows the browser value', async () => {
        ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
        const container = document.createElement('div')
        container.innerHTML = renderToString(createElement(Probe, { read: () => 'browser' }))
        const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
        await act(async () => {
            hydrateRoot(container, createElement(Probe, { read: () => 'browser' }))
        })
        expect(container.textContent).toBe('browser')
        expect(errors).not.toHaveBeenCalled()
        errors.mockRestore()
    })
})
