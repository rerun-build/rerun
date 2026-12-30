import type { WelcomeStage } from '@rerun/contracts'
import { act, render, screen, within } from '@testing-library/react-native'
import { Keyboard } from 'react-native'

import { WelcomeBackHost } from './WelcomeBackHost'

jest.mock('react-native-reanimated', () => jest.requireActual('react-native-reanimated/mock'))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ me: { user: { name: 'Alex Doe' }, workspace: { id: 1 } } }) }))
jest.mock('@/data/useWorkspaceAgents', () => ({ useWorkspaceAgents: () => [] }))
jest.mock('@/components/ui/CoworkerFace', () => ({ CoworkerFace: () => null }))
jest.mock('@/components/ui/AppOverlay', () => {
    const { View } = jest.requireActual('react-native')
    return { AppOverlay: ({ children }: { children: React.ReactNode }) => <View testID="over-everything">{children}</View> }
})
jest.mock('react-native-svg', () => {
    const Shape = () => null
    return { __esModule: true, default: Shape, Defs: Shape, LinearGradient: Shape, Rect: Shape, Stop: Shape }
})

describe('WelcomeBackHost', () => {
    it('greets the person over every screen, and follows the stage', async () => {
        const at = (stage: WelcomeStage) => <WelcomeBackHost stage={stage} />
        const { rerender } = await render(at('machine'))
        const layer = within(screen.getByTestId('over-everything'))
        expect(layer.getByText("It's been a while, Alex!")).toBeTruthy()
        expect(layer.getByText('Getting your workspace ready')).toBeTruthy()

        await rerender(at('ready'))
        expect(layer.getByText('Good to see you again, Alex')).toBeTruthy()
    })

    it('puts the keyboard away, and again when a field under it takes the focus late', async () => {
        const dismiss = jest.spyOn(Keyboard, 'dismiss').mockImplementation(() => {})
        const listen = jest.spyOn(Keyboard, 'addListener')
        await render(<WelcomeBackHost stage="machine" />)
        expect(dismiss).toHaveBeenCalledTimes(1)
        const shown = listen.mock.calls.find(([event]) => event === 'keyboardDidShow')?.[1]
        await act(async () => shown?.({} as never))
        expect(dismiss).toHaveBeenCalledTimes(2)
    })
})
