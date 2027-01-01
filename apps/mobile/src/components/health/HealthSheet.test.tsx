import { fireEvent, render, screen } from '@testing-library/react-native'
import { Platform } from 'react-native'

import { HealthSheet } from './HealthSheet'
import type { HealthSharing } from './health-model'

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('expo-image', () => ({ Image: () => null }))
jest.mock('@/data/useBrand', () => ({ useBrandName: () => 'Rerun' }))
jest.mock('@/lib/haptics', () => ({ selectionAsync: jest.fn() }))

const SOURCE = Platform.OS === 'android' ? 'Health Connect' : 'Apple Health'
const OFF: HealthSharing = { phase: 'off', kinds: ['steps', 'sleep', 'heart', 'workouts'], notAllowed: [], latest: {}, syncedAgo: null, notice: null }
const ON: HealthSharing = { ...OFF, phase: 'on', latest: { steps: 8412, sleepMinutes: 432, restingBeats: 54, workouts: 3 }, syncedAgo: { unit: 'minutes', count: 4 } }

const handlers = () => ({ onKind: jest.fn(), onContinue: jest.fn(), onOpenHealthConnect: jest.fn(), onStop: jest.fn(), onClose: jest.fn(), onPrivacy: jest.fn() })

describe('HealthSheet', () => {
    it('says what leaves the phone and who can ask about it before anything is asked', async () => {
        const on = handlers()
        await render(<HealthSheet sharing={OFF} {...on} />)
        expect(screen.getByText(SOURCE)).toBeTruthy()
        expect(screen.getByText(/even when the app is closed.*AI provider, such as OpenAI.*anyone in the workspace/)).toBeTruthy()
        await fireEvent.press(screen.getByRole('button', { name: 'Continue' }))
        expect(on.onContinue).toHaveBeenCalled()
        expect(screen.queryByText('Stop sharing')).toBeNull()
    })

    it('does not go on with nothing picked', async () => {
        const on = handlers()
        await render(<HealthSheet sharing={{ ...OFF, kinds: [] }} {...on} />)
        await fireEvent.press(screen.getByRole('button', { name: 'Continue' }))
        expect(on.onContinue).not.toHaveBeenCalled()
    })

    it('shows the last figures, when they came and how to stop', async () => {
        const on = handlers()
        await render(<HealthSheet sharing={ON} {...on} />)
        expect(screen.getByText(`${SOURCE} is shared`)).toBeTruthy()
        expect(screen.getByText('Synced 4 min ago')).toBeTruthy()
        expect(screen.getByText('Yesterday · 8,412')).toBeTruthy()
        expect(screen.getByText('At rest · 54 bpm')).toBeTruthy()
        expect(screen.getByText('7 days · 3')).toBeTruthy()
        await fireEvent.press(screen.getByText('Stop sharing'))
        expect(on.onStop).toHaveBeenCalled()
    })

    it('opens the phone settings from a kind that is not allowed', async () => {
        const on = handlers()
        await render(<HealthSheet sharing={{ ...ON, notAllowed: ['heart'] }} {...on} />)
        await fireEvent.press(screen.getByText('Not allowed'))
        expect(on.onOpenHealthConnect).toHaveBeenCalled()
    })
})
