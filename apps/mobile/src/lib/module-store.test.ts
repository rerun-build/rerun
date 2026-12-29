import { act, renderHook } from '@testing-library/react-native'

import { moduleStore } from './module-store'

describe('moduleStore', () => {
    it('reads its first value on the first look, once', () => {
        const read = jest.fn(() => 'kept')
        const store = moduleStore(read)
        expect(read).not.toHaveBeenCalled()
        expect([store.get(), store.get()]).toEqual(['kept', 'kept'])
        expect(read).toHaveBeenCalledTimes(1)
    })

    it('never reads a value set before the first look', () => {
        const read = jest.fn(() => 'kept')
        const store = moduleStore(read)
        store.set('chosen')
        expect(store.get()).toBe('chosen')
        expect(read).not.toHaveBeenCalled()
    })

    it('shows a change on every screen, and tells it that a screen started to listen', async () => {
        const onSubscribe = jest.fn()
        const store = moduleStore(() => 1, onSubscribe)
        const [first, second] = [await renderHook(() => store.useValue()), await renderHook(() => store.useValue())]
        expect(onSubscribe).toHaveBeenCalledTimes(2)
        await act(async () => store.set(2))
        expect([first.result.current, second.result.current]).toEqual([2, 2])
    })
})
