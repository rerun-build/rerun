import { render, screen } from '@testing-library/react-native'
import { Text } from 'react-native'
import * as Reanimated from 'react-native-reanimated'

import { TextShimmer } from './TextShimmer'

describe('TextShimmer', () => {
    afterEach(() => jest.restoreAllMocks())

    it('keeps one readable copy of the text, the swept one hidden from screen readers', async () => {
        await render(
            <TextShimmer>
                <Text>Working</Text>
            </TextShimmer>
        )
        expect(screen.getAllByText('Working')).toHaveLength(1)
    })

    it('shows the text still when the phone asks for less motion', async () => {
        jest.spyOn(Reanimated, 'useReducedMotion').mockReturnValue(true)
        await render(
            <TextShimmer>
                <Text style={{ color: 'red' }}>Working</Text>
            </TextShimmer>
        )
        expect(screen.getByText('Working')).toHaveStyle({ color: 'red' })
    })
})
