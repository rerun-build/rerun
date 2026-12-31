import { fireEvent, render, screen } from '@testing-library/react-native'

import { VoiceScreen } from '@/components/settings/voice/VoiceScreen'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() }, useNavigation: () => ({ getState: () => ({ index: 1 }) }), useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]) }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('expo-audio', () => ({ setAudioModeAsync: jest.fn(async () => {}), createAudioPlayer: jest.fn() }))
jest.mock('expo-speech', () => ({ speak: jest.fn(), stop: async () => {} }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: null, me: null }) }))
let mockVoices: Record<string, string> = {}
jest.mock('@/call/call-prefs', () => ({
    useCallPrefs: () => ({ voices: mockVoices }),
    changeCallPrefs: (change: (prefs: { voices: Record<string, string> }) => { voices: Record<string, string> }) => {
        mockVoices = change({ voices: mockVoices }).voices
    },
}))

const checked = (voice: string) => screen.getByTestId(`voice-${voice}`).props.accessibilityState.checked

describe('the voice of the calls', () => {
    beforeEach(() => {
        mockVoices = {}
    })

    it('says how each voice sounds, and nothing under the phone’s own', async () => {
        await render(<VoiceScreen />)
        expect(screen.getByLabelText('Hope, Calm, clear')).toBeTruthy()
        expect(screen.getByLabelText('Brian, Calm, deep')).toBeTruthy()
        expect(screen.getByLabelText('Phone voice')).toBeTruthy()
        expect(checked('en-hope')).toBe(true)
    })

    it('keeps the voice picked before the list grew', async () => {
        mockVoices = { en: 'en-mark' }
        await render(<VoiceScreen />)
        expect(checked('en-mark')).toBe(true)
        expect(checked('en-hope')).toBe(false)
    })

    it('keeps the voice a tap picks, by its id', async () => {
        await render(<VoiceScreen />)
        await fireEvent.press(screen.getByTestId('voice-en-brian'))
        expect(mockVoices).toEqual({ en: 'en-brian' })
    })
})
