import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { useEffect, useState } from 'react'
import { Text } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { useSharedValue } from 'react-native-reanimated'

import { ConversationPager, SLIDE_MS, useHoldPageAwake } from './ConversationPager'
import type { ConversationPage } from './conversation-pages'

const PAGES: ConversationPage[] = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => ({ key: id, sessionId: id }))

// The conversations whose effects are live: what a page keeps running (its refresh, its realtime,
// the coworker's screen) while it is mounted and awake.
const awake = new Set<string>()
const draftSetters = new Map<string, (draft: string) => void>()
const holdSetters = new Map<string, (holding: boolean) => void>()

function Page({ id }: { id: string }) {
    const [draft, setDraft] = useState('')
    const [holding, setHolding] = useState(false)
    useHoldPageAwake(holding)
    useEffect(() => {
        awake.add(id)
        draftSetters.set(id, setDraft)
        holdSetters.set(id, setHolding)
        return () => {
            awake.delete(id)
        }
    }, [id])
    return <Text>{`${id}:${draft}`}</Text>
}

function Pager({ activeIndex }: { activeIndex: number }) {
    const progress = useSharedValue(activeIndex)
    return <ConversationPager pages={PAGES} activeIndex={activeIndex} progress={progress} onSettle={() => {}} renderPage={page => <Page id={page.key} />} />
}

async function openPager() {
    const view = await render(
        <GestureHandlerRootView>
            <Pager activeIndex={0} />
        </GestureHandlerRootView>
    )
    await fireEvent(screen.getByTestId('conversation-pager'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 390, height: 844 } } })
    return view
}

async function goTo(view: Awaited<ReturnType<typeof render>>, index: number) {
    await view.rerender(
        <GestureHandlerRootView>
            <Pager activeIndex={index} />
        </GestureHandlerRootView>
    )
    await act(async () => {})
}

const landSlide = () => act(async () => jest.advanceTimersByTime(SLIDE_MS))
const awakeNow = () => [...awake].sort()

describe('the conversation pager', () => {
    beforeEach(() => {
        jest.useFakeTimers()
        awake.clear()
        draftSetters.clear()
        holdSetters.clear()
    })

    afterEach(() => {
        jest.useRealTimers()
    })

    it('puts to sleep the conversations swiped away, and wakes them with what was typed', async () => {
        const view = await openPager()
        await act(async () => draftSetters.get('a')?.('a draft'))
        for (const index of [1, 2, 3, 4, 5]) await goTo(view, index)
        await landSlide()

        expect(awakeNow()).toEqual(['e', 'f'])

        for (const index of [4, 3, 2, 1, 0]) await goTo(view, index)
        await landSlide()

        expect(awake.has('a')).toBe(true)
        expect(screen.getByText('a:a draft', { includeHiddenElements: true })).toBeTruthy()
        expect(awakeNow()).toEqual(['a', 'b'])
    })

    it('keeps the page left drawn while a tab picked further away slides in, and puts it to sleep once there', async () => {
        const view = await openPager()
        await goTo(view, 4)

        expect(awake.has('a')).toBe(true)

        await landSlide()

        expect(awakeNow()).toEqual(['d', 'e', 'f'])
    })

    it('keeps awake a conversation whose run goes on, until it lets go', async () => {
        const view = await openPager()
        await act(async () => holdSetters.get('a')?.(true))
        for (const index of [1, 2, 3, 4, 5]) await goTo(view, index)
        await landSlide()

        expect(awake.has('a')).toBe(true)

        await act(async () => holdSetters.get('a')?.(false))

        expect(awakeNow()).toEqual(['e', 'f'])
    })
})
