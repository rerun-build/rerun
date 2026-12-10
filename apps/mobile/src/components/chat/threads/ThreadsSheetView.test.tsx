import { fireEvent, render, screen } from '@testing-library/react-native'

import type { ThreadItem } from './general-threads'
import type { PlaceChip } from './ThreadPlaceChips'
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

const thread = (id: string, title: string, status: ThreadItem['status'], source: ThreadItem['source'] = 'dashboard'): ThreadItem => ({ id, title, status, source, automationName: null, outcome: null, originAgentName: null, createdAt: new Date().toISOString(), firstMessage: `Opened ${title}` })

const THREADS = [thread('a', 'Reply to Qonto', 'awaiting_approval'), thread('b', 'Posts for next week', 'working'), thread('c', 'Competitor pricing', 'idle')]

const CHIPS: PlaceChip[] = [
    { key: 'needs', label: 'Needs you', count: 1, attention: true },
    { key: 'chat', label: 'Chats', count: 2 },
    { key: 'routine:n:Monday digest', label: 'Monday digest', count: 4, failed: true },
]

const renderSheet = (props: Partial<Parameters<typeof ThreadsSheetView>[0]> = {}) =>
    render(<ThreadsSheetView name="Pulse" threads={THREADS} loaded empty={false} chips={CHIPS} place="chat" onPlaceChange={() => {}} olderLeft={false} loadingOlder={false} onLoadOlder={() => {}} onOpen={() => {}} onNew={() => {}} onClose={() => {}} {...props} />)

describe('the Threads sheet', () => {
    it('lists the threads of the place picked, newest first', async () => {
        await renderSheet()
        expect(screen.getAllByLabelText(/^Open thread /).map(node => node.props.accessibilityLabel)).toEqual(['Open thread Reply to Qonto', 'Open thread Posts for next week', 'Open thread Competitor pricing'])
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
        await renderSheet({ threads: [], empty: true })
        expect(screen.getByText('No threads yet')).toBeTruthy()
    })

    it('reads older threads on demand', async () => {
        const older = jest.fn()
        await renderSheet({ olderLeft: true, onLoadOlder: older })
        await fireEvent.press(screen.getByText('Show older threads'))
        expect(older).toHaveBeenCalledTimes(1)
    })

    describe('sorted into places', () => {
        it('names each place with how many threads it holds, the one picked marked', async () => {
            await renderSheet()
            expect(screen.getByRole('tab', { name: 'Needs you, 1' })).toBeTruthy()
            expect(screen.getByRole('tab', { name: 'Chats, 2', selected: true })).toBeTruthy()
            expect(screen.getByRole('tab', { name: 'Monday digest, 4' })).toBeTruthy()
        })

        it('goes to the place picked', async () => {
            const pick = jest.fn()
            await renderSheet({ onPlaceChange: pick })
            await fireEvent.press(screen.getByRole('tab', { name: 'Monday digest, 4' }))
            expect(pick).toHaveBeenCalledWith('routine:n:Monday digest')
        })

        it('says so when the place picked holds no thread', async () => {
            await renderSheet({ threads: [], place: 'needs' })
            expect(screen.getByText('Nothing waits on you')).toBeTruthy()
            await renderSheet({ threads: [], place: 'chat' })
            expect(screen.getByText('No threads here yet')).toBeTruthy()
            expect(screen.queryByText('No threads yet')).toBeNull()
        })
    })
})
