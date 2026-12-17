// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useAdminNavGroups } from './useAdminNavGroups'

const KEY = 'rerun-admin-nav-groups'

let root: Root
let seen: ReturnType<typeof useAdminNavGroups>

function Probe({ onRender }: { onRender: (groups: ReturnType<typeof useAdminNavGroups>) => void }) {
    onRender(useAdminNavGroups())
    return null
}

async function mount() {
    await act(async () => root.render(createElement(Probe, { onRender: groups => (seen = groups) })))
}

async function fromAnotherWindow(key: string | null) {
    await act(async () => window.dispatchEvent(new StorageEvent('storage', { key })))
}

beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    localStorage.clear()
    root = createRoot(document.createElement('div'))
})

afterEach(() => {
    act(() => root.unmount())
})

describe('useAdminNavGroups', () => {
    it('keeps a group folded here, where a reload finds it', async () => {
        await mount()
        await act(async () => seen.setGroupOpen('Billing', false))
        expect(seen.groups).toEqual({ Billing: false })
        expect(JSON.parse(localStorage.getItem(KEY) ?? '{}')).toEqual({ Billing: false })
    })

    it('follows a group folded in another window', async () => {
        await mount()
        localStorage.setItem(KEY, JSON.stringify({ Pool: false }))
        await fromAnotherWindow(KEY)
        expect(seen.groups).toEqual({ Pool: false })
    })

    it('goes back to the defaults when another window clears the storage', async () => {
        await mount()
        await act(async () => seen.setGroupOpen('Billing', false))
        localStorage.clear()
        await fromAnotherWindow(null)
        expect(seen.groups).toEqual({})
    })

    it('ignores another key', async () => {
        await mount()
        await act(async () => seen.setGroupOpen('Billing', false))
        localStorage.setItem(KEY, JSON.stringify({}))
        await fromAnotherWindow('something-else')
        expect(seen.groups).toEqual({ Billing: false })
    })
})
