import type { CoworkerDomainView } from '@rerun/contracts'
import { render, screen } from '@testing-library/react-native'

import { CoworkerDomainScreen } from '@/components/settings/email/CoworkerDomainScreen'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() }, useNavigation: () => ({ getState: () => ({ index: 1 }) }) }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)

const mockView: CoworkerDomainView = { sharedDomain: 'mail.example.com', domain: null, coworkers: [{ agentId: '12', name: 'Ada', address: 'ada@mail.example.com' }] }
jest.mock('@/components/settings/email/useCoworkerDomain', () => ({ useCoworkerDomain: () => mockView }))

describe('the Email page of the settings', () => {
    it('shows each coworker with its address, ready to copy', async () => {
        await render(<CoworkerDomainScreen />)
        expect(screen.getByText('Ada')).toBeTruthy()
        expect(screen.getByText('ada@mail.example.com')).toBeTruthy()
        expect(screen.getByTestId('coworker-email-copy')).toBeTruthy()
    })
})
