import { act, renderHook } from '@testing-library/react-native'
import { createElement, type PropsWithChildren } from 'react'
import { makeMutable } from 'react-native-reanimated'

import type { ThreadItem } from './general-threads'
import { RowFoldContext, useRowHeight, useRowsFolding, type RowFold } from './row-fold'

const thread = (id: string, status: ThreadItem['status']) => ({ id, status }) as ThreadItem
const rows = (...leading: ThreadItem[]) => ({ rows: { leading, after: new Map<number, ThreadItem[]>() } })
const show = (initialProps: ReturnType<typeof rows>) => renderHook((props: ReturnType<typeof rows>) => useRowsFolding(props.rows), { initialProps })
const settle = () => act(async () => void (await jest.advanceTimersByTimeAsync(1_000)))

describe('whether a row is on its way between card and row', () => {
    beforeEach(() => jest.useFakeTimers())
    afterEach(() => jest.useRealTimers())

    it('says so from the end of a run until the row has settled', async () => {
        const { result, rerender } = await show(rows(thread('a', 'working')))
        expect(result.current).toBe(false)
        await rerender(rows(thread('a', 'idle')))
        expect(result.current).toBe(true)
        await settle()
        expect(result.current).toBe(false)
    })

    it('leaves a conversation that just came in to its own entrance', async () => {
        const { result, rerender } = await show(rows(thread('a', 'idle')))
        await rerender(rows(thread('a', 'idle'), thread('b', 'working')))
        expect(result.current).toBe(false)
    })
})

describe('a run that ends while the thread is read', () => {
    async function foldARow(end: number | null) {
        const scrollToEnd = jest.fn()
        const fold = { scrollRef: { current: { scrollToEnd } }, place: makeMutable(null), endOffset: () => end } as unknown as RowFold
        const wrapper = ({ children }: PropsWithChildren) => createElement(RowFoldContext, { value: fold }, children)
        const { rerender } = await renderHook((props: { height: number }) => useRowHeight(props.height), { initialProps: { height: 64 }, wrapper })
        expect(scrollToEnd).not.toHaveBeenCalled()
        await rerender({ height: 40 })
        await act(async () => {})
        return scrollToEnd
    }

    it('brings up what came in below its row meanwhile, once it has settled', async () => {
        expect(await foldARow(818)).toHaveBeenCalledTimes(1)
    })

    it('leaves the thread where the person scrolled it', async () => {
        expect(await foldARow(null)).not.toHaveBeenCalled()
    })
})
