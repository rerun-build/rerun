import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'

import { AppText } from '@/components/ui/AppText'

const mockReading = { rightToLeft: false }
jest.mock('@/lib/reading-direction', () => ({
    get RIGHT_TO_LEFT() {
        return mockReading.rightToLeft
    },
}))

async function spacingOf(rightToLeft: boolean, letterSpacing?: number) {
    mockReading.rightToLeft = rightToLeft
    await render(<AppText style={letterSpacing === undefined ? undefined : { letterSpacing }}>Label</AppText>)
    return StyleSheet.flatten(screen.getByText('Label').props.style).letterSpacing
}

describe('AppText', () => {
    it('keeps its tightened letters left to right', async () => {
        expect(await spacingOf(false)).toBe(-0.1)
        expect(await spacingOf(false, -0.2)).toBe(-0.2)
    })

    it('never tightens right to left, where Android would cut the label', async () => {
        expect(await spacingOf(true)).toBe(0)
        expect(await spacingOf(true, -0.2)).toBe(0)
    })

    it('keeps letters set apart on purpose right to left', async () => {
        expect(await spacingOf(true, 4)).toBe(4)
    })
})
