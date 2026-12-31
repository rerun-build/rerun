import { act, fireEvent, render, renderHook, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'

import { GLASS_BUTTON_SIZE } from '@/components/ui/GlassButton'
import { DEFAULT_CHAT_LOOK, useChatLook, type AvatarSize } from '@/lib/chat-look'
import { palette, spacing } from '@/theme/tokens'

import { ChatHeader, useChatHeaderHeight } from './ChatHeader'

jest.mock('expo-secure-store', () => ({ getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => {}) }))

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('@/components/ui/GlassButton', () => {
    const { Pressable } = jest.requireActual('react-native')
    return { ...jest.requireActual('@/components/ui/GlassButton'), GlassButton: ({ label, onPress }: { label: string; onPress: () => void }) => <Pressable accessibilityLabel={label} onPress={onPress} /> }
})
jest.mock('@/components/ui/GlassSurface', () => {
    const { View } = jest.requireActual('react-native')
    return { GlassSurface: ({ glassEffectStyle, children }: { glassEffectStyle: { style: string }; children: React.ReactNode }) => <View testID={`glass:${glassEffectStyle.style}`}>{children}</View> }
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

describe('the face chosen on the Appearance page', () => {
    it('sits without its glass disc when the backdrop is off, and grows the band with its size', async () => {
        const hook = await renderHook(() => ({ look: useChatLook(), height: useChatHeaderHeight() }))
        const medium = hook.result.current.height
        await act(() => hook.result.current.look.setLook({ avatarBackdrop: 'none', avatarSize: 'large' }))
        expect(hook.result.current.height).toBe(medium + 20)
        await render(<ChatHeader coworker={coworker} conversation={{ kind: 'general' }} running={false} />)
        expect(screen.getByTestId('chat-header-face-bare')).toBeTruthy()
        await act(() => hook.result.current.look.setLook(DEFAULT_CHAT_LOOK))
    })
})

describe('the band that hides the messages passing under the header', () => {
    const bandBottom = () => {
        const { height, backgroundColor, transform } = StyleSheet.flatten(screen.getByTestId('chat-header-band').props.style)
        expect(backgroundColor).toBe(palette.light.background)
        return height + transform[0].translateY
    }
    const header = (folded: boolean) => <ChatHeader coworker={coworker} conversation={{ kind: 'general' }} running={false} folded={folded} />

    it.each<AvatarSize>(['small', 'medium', 'large'])('is opaque down to the name, then to the capsule once folded, with a %s face', async avatarSize => {
        const hook = await renderHook(() => ({ look: useChatLook(), height: useChatHeaderHeight() }))
        await act(() => hook.result.current.look.setLook({ avatarSize }))
        const unfolded = await render(header(false))
        expect(bandBottom()).toBe(hook.result.current.height)
        await unfolded.unmount()
        await render(header(true))
        expect(bandBottom()).toBe(spacing.xs + GLASS_BUTTON_SIZE)
        await act(() => hook.result.current.look.setLook(DEFAULT_CHAT_LOOK))
    })
})

describe('the glass of the header', () => {
    it('stays on every layer while the header folds and unfolds: iOS drops the glass put back on a layer still invisible', async () => {
        const glass = () => screen.getAllByTestId(/^glass:/).map(surface => surface.props.testID)
        const header = (folded: boolean) => <ChatHeader coworker={coworker} conversation={{ kind: 'general' }} running={false} folded={folded} />
        const everyLayer = ['glass:regular', 'glass:regular', 'glass:regular']

        await render(header(false))
        expect(glass()).toEqual(everyLayer)
        await screen.rerender(header(true))
        expect(glass()).toEqual(everyLayer)
        await screen.rerender(header(false))
        expect(glass()).toEqual(everyLayer)
    })
})
