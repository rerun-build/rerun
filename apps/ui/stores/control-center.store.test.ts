import { beforeEach, describe, expect, it } from 'vitest'

import { useControlCenterStore } from './control-center.store'

const INITIAL = useControlCenterStore.getState()

beforeEach(() => {
    useControlCenterStore.setState(INITIAL, true)
})

describe('recent agents', () => {
    it('remembers the agents opened, the latest first and each once', () => {
        const { rememberAgent } = useControlCenterStore.getState()
        rememberAgent('a')
        rememberAgent('b')
        rememberAgent('a')
        expect(useControlCenterStore.getState().recentAgentIds).toEqual(['a', 'b'])
    })

    it('keeps the list for the session when the browser storage is out of reach', () => {
        expect(() => useControlCenterStore.getState().rememberAgent('a')).not.toThrow()
        expect(useControlCenterStore.getState().recentAgentIds).toEqual(['a'])
    })
})

describe('the chip the search opens on', () => {
    it('opens on the conversations for ⌘P, and on every chip again once closed', () => {
        const store = useControlCenterStore.getState()
        store.openConversationSearch()
        expect(useControlCenterStore.getState()).toMatchObject({ open: true, openFilter: 'conversation' })
        store.setOpen(false)
        store.openControlCenter()
        expect(useControlCenterStore.getState()).toMatchObject({ open: true, openFilter: 'all' })
    })
})
