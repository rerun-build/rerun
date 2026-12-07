import { fireEvent, render, screen } from '@testing-library/react-native'

import type { ThreadItem } from './general-threads'
import { ThreadsSheetView } from './ThreadsSheetView'

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('@/components/ui/GlassButton', () => {
    const { Pressable } = jest.requireActual('react-native')
    return { ...jest.requireActual('@/components/ui/GlassButton'), GlassButton: ({ label, onPress }: { label: string; onPress: () => void }) => <Pressable accessibilityLabel={label} onPress={onPress} /> }
})
jest.mock('react-native-svg', () => {
    const Shape = () => null
    return { __esModule: true, default: Shape, Svg: Shape, Path: Shape, G: Shape, Circle: Shape, Rect: Shape, Defs: Shape, LinearGradient: Shape, RadialGradient: Shape, Stop: Shape, Polygon: Shape, Ellipse: Shape, Line: Shape, ClipPath: Shape, Mask: Shape, Pattern: Shape }
})

const thread = (id: string, title: string, status: ThreadItem['status']): ThreadItem => ({ id, title, status, source: 'dashboard', automationName: null, outcome: null, originAgentName: null, createdAt: new Date().toISOString(), firstMessage: `Opened ${title}` })

const THREADS = [thread('a', 'Reply to Qonto', 'awaiting_approval'), thread('b', 'Posts for next week', 'working'), thread('c', 'Competitor pricing', 'idle')]

const renderSheet = (props: Partial<Parameters<typeof ThreadsSheetView>[0]> = {}) =>
    render(<ThreadsSheetView name="Pulse" threads={THREADS} loaded olderLeft={false} loadingOlder={false} onLoadOlder={() => {}} onOpen={() => {}} onNew={() => {}} onClose={() => {}} {...props} />)

describe('the Threads sheet', () => {
    it('lists what waits on the person first, then what runs, then the rest', async () => {
        await renderSheet()
        const sections = screen.getAllByText(/^(Needs you|Working|Done)\s+\d+$/).map(node => (node.props.children as unknown[])[0])
        expect(sections).toEqual(['Needs you', 'Working', 'Done'])
    })

    it('opens a thread, or a new one', async () => {
        const open = jest.fn()
        const fresh = jest.fn()
        await renderSheet({ onOpen: open, onNew: fresh })
        await fireEvent.press(screen.getByLabelText('Open thread Posts for next week'))
        await fireEvent.press(screen.getByLabelText('New thread'))
        expect(open).toHaveBeenCalledWith('b')
        expect(fresh).toHaveBeenCalledTimes(1)
    })

    it('says so when the coworker has no thread yet', async () => {
        await renderSheet({ threads: [] })
        expect(screen.getByText('No threads yet')).toBeTruthy()
    })

    it('reads older threads on demand', async () => {
        const older = jest.fn()
        await renderSheet({ olderLeft: true, onLoadOlder: older })
        await fireEvent.press(screen.getByText('Show older threads'))
        expect(older).toHaveBeenCalledTimes(1)
    })
})
