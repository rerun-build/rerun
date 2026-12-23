import { render, screen } from '@testing-library/react-native'
import { useEffect } from 'react'
import * as Reanimated from 'react-native-reanimated'

import { NewThreadPullHint } from './NewThreadPullHint'

const pulledBy = (value: number) => ({ value }) as Reanimated.SharedValue<number>

describe('NewThreadPullHint', () => {
    beforeEach(() => jest.spyOn(Reanimated, 'useAnimatedReaction').mockImplementation((prepare, react) => useEffect(() => react(prepare(), null))))
    afterEach(() => jest.restoreAllMocks())

    it('draws nothing while the thread rests', async () => {
        await render(<NewThreadPullHint progress={pulledBy(0)} />)
        expect(screen.queryByText('Swipe up for a new conversation')).toBeNull()
        expect(screen.queryByText('Release for a new conversation')).toBeNull()
    })

    it('says what the pull does, and what letting go does, once the thread is pulled', async () => {
        await render(<NewThreadPullHint progress={pulledBy(0.5)} />)
        expect(screen.getByText('Swipe up for a new conversation')).toBeTruthy()
        expect(screen.getByText('Release for a new conversation')).toBeTruthy()
    })
})
