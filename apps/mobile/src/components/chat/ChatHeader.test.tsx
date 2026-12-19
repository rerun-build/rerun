import { fireEvent, render, screen } from '@testing-library/react-native'

import { ChatHeader } from './ChatHeader'

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('@/components/ui/GlassButton', () => {
    const { Pressable } = jest.requireActual('react-native')
    return { ...jest.requireActual('@/components/ui/GlassButton'), GlassButton: ({ label, onPress }: { label: string; onPress: () => void }) => <Pressable accessibilityLabel={label} onPress={onPress} /> }
})
jest.mock('react-native-svg', () => {
    const Shape = () => null
    return { __esModule: true, default: Shape, Svg: Shape, Path: Shape, G: Shape, Circle: Shape, Rect: Shape, Defs: Shape, LinearGradient: Shape, RadialGradient: Shape, Stop: Shape, Polygon: Shape, Ellipse: Shape, Line: Shape, ClipPath: Shape, Mask: Shape }
})

const coworker = { id: 'pulse', kind: 'coworker' as const, name: 'Support', status: 'idle' as const }

describe('the header of General', () => {
    it('opens the conversations, saying how many wait on the person', async () => {
        const open = jest.fn()
        await render(<ChatHeader coworker={coworker} conversation={{ kind: 'general' }} running={false} onBack={() => {}} threads={{ waiting: 2, onOpen: open }} />)
        expect(screen.getByText('2')).toBeTruthy()
        await fireEvent.press(screen.getByLabelText('Conversations, 2 waiting on you'))
        expect(open).toHaveBeenCalledTimes(1)
    })

    it('shows no count while nothing waits', async () => {
        await render(<ChatHeader coworker={coworker} conversation={{ kind: 'general' }} running={false} threads={{ waiting: 0, onOpen: () => {} }} />)
        expect(screen.getByLabelText('Conversations')).toBeTruthy()
        expect(screen.getByLabelText('Support, General')).toBeTruthy()
    })
})

describe('the buttons of General', () => {
    it('offers a call beside the conversations, and no menu', async () => {
        const call = jest.fn()
        await render(<ChatHeader coworker={coworker} conversation={{ kind: 'general' }} running={false} onBack={() => {}} threads={{ waiting: 0, onOpen: () => {} }} callable onCall={call} />)
        expect(screen.getByLabelText('Conversations')).toBeTruthy()
        expect(screen.queryByText('Reset General')).toBeNull()
        await fireEvent.press(screen.getByLabelText('Call'))
        expect(call).toHaveBeenCalledTimes(1)
    })
})

describe('the header of a conversation', () => {
    it('names the coworker alone, the conversation only to a screen reader', async () => {
        await render(<ChatHeader coworker={coworker} conversation={{ kind: 'thread', title: 'Weekly quota failure' }} running={false} onBack={() => {}} threads={{ waiting: 0, onOpen: () => {} }} />)
        expect(screen.getByLabelText('Support, Weekly quota failure')).toBeTruthy()
        expect(screen.getByLabelText('Conversations')).toBeTruthy()
    })

    it('calls a conversation not sent yet a new one', async () => {
        await render(<ChatHeader coworker={coworker} conversation={{ kind: 'thread', title: null }} running={false} onBack={() => {}} />)
        expect(screen.getByLabelText('Support, New conversation')).toBeTruthy()
    })
})
