import { act, render, screen } from '@testing-library/react-native'
import type { ComponentProps } from 'react'
import { Text } from 'react-native'
import { Gesture, GestureHandlerRootView } from 'react-native-gesture-handler'

import { MOTION } from '@/theme/motion'

import { TranscriptScrollView } from './TranscriptScrollView'

type Props = ComponentProps<typeof TranscriptScrollView>

const props = (thread: Pick<Props, 'overflows' | 'centered'>) =>
    ({
        scrollRef: { current: null },
        handlers: {},
        pull: { androidPan: Gesture.Pan(), liftedStyle: {} },
        raisedAtRest: 0,
        footerHeight: 100,
        paddingTop: 100,
        children: <Text>Hello</Text>,
        ...thread,
    }) as unknown as Props

const placeKept = () => screen.getByTestId('conversation-thread').props.maintainVisibleContentPosition
const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms))

const SHORT = props({ overflows: false, centered: false })
const TALL = props({ overflows: true, centered: false })
const EMPTY_OVER_KEYBOARD = props({ overflows: true, centered: true })

describe('the place kept under earlier messages', () => {
    beforeEach(() => jest.useFakeTimers())
    afterEach(() => jest.useRealTimers())

    it('is not kept while the transcript still slides up, the first time a reply outgrows the screen', async () => {
        const view = await render(<TranscriptScrollView {...SHORT} />, { wrapper: GestureHandlerRootView })
        await view.rerender(<TranscriptScrollView {...TALL} />)
        expect(placeKept()).toBeUndefined()
        await wait(MOTION.base)
        expect(placeKept()).toBeUndefined()
        await wait(MOTION.base)
        expect(placeKept()).toEqual({ minIndexForVisible: 0 })
    })

    it('is let go at once when the thread fits the screen again, and waits again after', async () => {
        const view = await render(<TranscriptScrollView {...TALL} />, { wrapper: GestureHandlerRootView })
        await wait(MOTION.base * 2)
        await view.rerender(<TranscriptScrollView {...SHORT} />)
        expect(placeKept()).toBeUndefined()
        await view.rerender(<TranscriptScrollView {...TALL} />)
        expect(placeKept()).toBeUndefined()
    })

    it('is never kept on the empty state, taller than the room over the keyboard', async () => {
        const view = await render(<TranscriptScrollView {...EMPTY_OVER_KEYBOARD} />, { wrapper: GestureHandlerRootView })
        await wait(MOTION.base * 2)
        expect(placeKept()).toBeUndefined()
        await view.rerender(<TranscriptScrollView {...TALL} />)
        expect(placeKept()).toBeUndefined()
    })

    it('is not kept by an overflow shorter than the slide, nor at once by the next one', async () => {
        const view = await render(<TranscriptScrollView {...TALL} />, { wrapper: GestureHandlerRootView })
        await wait(MOTION.base)
        await view.rerender(<TranscriptScrollView {...SHORT} />)
        await wait(MOTION.base * 2)
        await view.rerender(<TranscriptScrollView {...TALL} />)
        expect(placeKept()).toBeUndefined()
    })
})
