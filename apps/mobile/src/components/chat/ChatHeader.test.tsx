import { fireEvent, render, screen } from '@testing-library/react-native'
import type { ReactNode } from 'react'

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
jest.mock('@/components/ui/NativeMenu', () => {
    const { Pressable, Text } = jest.requireActual('react-native')
    const Pass = ({ children }: { children?: ReactNode }) => children ?? null
    const Item = ({ label, onPress }: { label: string; onPress: () => void }) => (
        <Pressable onPress={onPress}>
            <Text>{label}</Text>
        </Pressable>
    )
    return { NativeMenu: Pass, MenuItem: Item, MenuSection: Pass, CircleTrigger: () => null }
})

const coworker = { id: 'pulse', kind: 'coworker' as const, name: 'Support', status: 'idle' as const }

describe('the header of General', () => {
    it('opens the threads, saying how many wait on the person', async () => {
        const open = jest.fn()
        await render(<ChatHeader coworker={coworker} conversation={{ kind: 'general' }} running={false} onBack={() => {}} threads={{ waiting: 2, onOpen: open }} />)
        expect(screen.getByText('2')).toBeTruthy()
        await fireEvent.press(screen.getByLabelText('Threads, 2 waiting on you'))
        expect(open).toHaveBeenCalledTimes(1)
    })

    it('shows no count while nothing waits, and no thread actions', async () => {
        await render(<ChatHeader coworker={coworker} conversation={{ kind: 'general' }} running={false} threads={{ waiting: 0, onOpen: () => {} }} onRenameSession={() => {}} />)
        expect(screen.getByLabelText('Threads')).toBeTruthy()
        expect(screen.queryByText('Rename')).toBeNull()
        expect(screen.getByLabelText('Support, General')).toBeTruthy()
    })
})

describe('the menu of General', () => {
    it('starts General over from its menu, beside the threads', async () => {
        const reset = jest.fn()
        await render(<ChatHeader coworker={coworker} conversation={{ kind: 'general' }} running={false} onBack={() => {}} threads={{ waiting: 0, onOpen: () => {} }} onResetGeneral={reset} />)
        expect(screen.getByLabelText('Threads')).toBeTruthy()
        await fireEvent.press(screen.getByText('Reset General'))
        expect(reset).toHaveBeenCalledTimes(1)
    })

    it('has nothing to offer before General has a row', async () => {
        await render(<ChatHeader coworker={coworker} conversation={{ kind: 'general' }} running={false} threads={{ waiting: 0, onOpen: () => {} }} />)
        expect(screen.queryByText('Reset General')).toBeNull()
    })
})

describe('the header of a thread', () => {
    it('names the thread beside the coworker and acts on it', async () => {
        const rename = jest.fn()
        const archive = jest.fn()
        await render(<ChatHeader coworker={coworker} conversation={{ kind: 'thread', title: 'Weekly quota failure' }} running={false} onBack={() => {}} onRenameSession={rename} onArchiveSession={archive} onDeleteSession={() => {}} />)
        expect(screen.getByLabelText('Support, Weekly quota failure')).toBeTruthy()
        expect(screen.queryByLabelText('Threads')).toBeNull()
        await fireEvent.press(screen.getByText('Rename'))
        await fireEvent.press(screen.getByText('Archive'))
        expect(rename).toHaveBeenCalledTimes(1)
        expect(archive).toHaveBeenCalledTimes(1)
        expect(screen.getByText('Delete')).toBeTruthy()
    })

    it('calls a thread not sent yet a new thread, with nothing to act on', async () => {
        await render(<ChatHeader coworker={coworker} conversation={{ kind: 'thread', title: null }} running={false} onBack={() => {}} />)
        expect(screen.getByLabelText('Support, New thread')).toBeTruthy()
        expect(screen.queryByText('Rename')).toBeNull()
    })
})
