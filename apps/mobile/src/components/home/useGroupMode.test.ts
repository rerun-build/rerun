import { act, renderHook } from '@testing-library/react-native'
import * as React from 'react'

import type { SuggestedGroup } from './useGroupMode'

jest.mock('expo-secure-store', () => ({ getItem: jest.fn(), setItemAsync: jest.fn(async () => {}) }))

type SecureStoreMock = { getItem: jest.Mock; setItemAsync: jest.Mock }

// The choice is read once per launch: each case starts from a fresh module, as a new launch would. React
// stays the one renderHook drives, or the hook would run on a second copy of it.
function freshLaunch(read: () => string | null) {
    let useGroupMode!: typeof import('./useGroupMode').useGroupMode
    let store!: SecureStoreMock
    jest.isolateModules(() => {
        jest.doMock('react', () => React)
        store = jest.requireMock<SecureStoreMock>('expo-secure-store')
        store.getItem.mockImplementation(read)
        store.setItemAsync.mockClear()
        ;({ useGroupMode } = jest.requireActual<typeof import('./useGroupMode')>('./useGroupMode'))
    })
    const mount = (suggestion?: SuggestedGroup) => renderHook(() => useGroupMode(suggestion))
    const shown = async (suggestion?: SuggestedGroup) => (await mount(suggestion)).result.current[0]
    return { mount, shown, store }
}

describe('useGroupMode', () => {
    it("follows the Home's suggestion while nothing was chosen on the device", async () => {
        const { shown } = freshLaunch(() => null)
        expect(await shown('box')).toBe('box')
        expect(await shown('recent')).toBe('recent')
    })

    it('lists in one list when the Home has no board yet and nothing was chosen', async () => {
        expect(await freshLaunch(() => null).shown()).toBe('recent')
    })

    it('keeps Recent chosen on a workspace whose coworkers sit in two Boxes, from one launch to the next', async () => {
        expect(await freshLaunch(() => 'recent').shown('box')).toBe('recent')
    })

    it('keeps By box chosen on a workspace with a single Box', async () => {
        expect(await freshLaunch(() => 'box').shown('recent')).toBe('box')
    })

    it('keeps Conversations chosen, whatever the Boxes suggest', async () => {
        expect(await freshLaunch(() => 'conversations').shown('box')).toBe('conversations')
    })

    it('falls back to the suggestion when the stored value is unknown or the device cannot be read', async () => {
        expect(await freshLaunch(() => 'by-date').shown('box')).toBe('box')
        const locked = freshLaunch(() => {
            throw new Error('locked')
        })
        expect(await locked.shown('box')).toBe('box')
    })

    it('shows in the Preferences, which have no board, the way the Home lists', async () => {
        const { mount, shown } = freshLaunch(() => null)
        await mount('box')
        expect(await shown()).toBe('box')
    })

    it('regroups the Home under the Preferences and keeps the choice on the device', async () => {
        const { mount, store } = freshLaunch(() => null)
        const home = await mount('box')
        const sheet = await mount()

        await act(async () => sheet.result.current[1]('recent'))

        expect(home.result.current[0]).toBe('recent')
        expect(sheet.result.current[0]).toBe('recent')
        expect(store.setItemAsync).toHaveBeenCalledWith('rerun.home-group', 'recent')
    })
})
