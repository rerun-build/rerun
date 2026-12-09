import { fireEvent, render, screen } from '@testing-library/react-native'
import { useState, type ReactNode } from 'react'

import { originChoices, threadsFrom, type OriginChoice, type ThreadItem } from './general-threads'
import { ThreadsSheetView } from './ThreadsSheetView'

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('@/components/ui/GlassButton', () => {
    const { Pressable } = jest.requireActual('react-native')
    return { ...jest.requireActual('@/components/ui/GlassButton'), GlassButton: ({ label, onPress }: { label: string; onPress: () => void }) => <Pressable accessibilityLabel={label} onPress={onPress} /> }
})
jest.mock('@/components/ui/NativeMenu', () => {
    const { Text, View } = jest.requireActual('react-native')
    const Pass = ({ children }: { children?: ReactNode }) => children ?? null
    return {
        NativeMenu: ({ trigger, children, label }: { trigger: ReactNode; children: ReactNode; label?: string }) => (
            <>
                <View accessibilityLabel={label}>{trigger}</View>
                {children}
            </>
        ),
        MenuSection: Pass,
        MenuToggle: ({ label, isOn, onChange }: { label: string; isOn: boolean; onChange: () => void }) => <Text onPress={onChange}>{`${label}${isOn ? ' (on)' : ''}`}</Text>,
    }
})
jest.mock('react-native-svg', () => {
    const Shape = () => null
    return { __esModule: true, default: Shape, Svg: Shape, Path: Shape, G: Shape, Circle: Shape, Rect: Shape, Defs: Shape, LinearGradient: Shape, RadialGradient: Shape, Stop: Shape, Polygon: Shape, Ellipse: Shape, Line: Shape, ClipPath: Shape, Mask: Shape, Pattern: Shape }
})

const thread = (id: string, title: string, status: ThreadItem['status'], source: ThreadItem['source'] = 'dashboard'): ThreadItem => ({ id, title, status, source, automationName: null, outcome: null, originAgentName: null, createdAt: new Date().toISOString(), firstMessage: `Opened ${title}` })

const THREADS = [thread('a', 'Reply to Qonto', 'awaiting_approval'), thread('b', 'Posts for next week', 'working'), thread('c', 'Competitor pricing', 'idle')]

const renderSheet = (props: Partial<Parameters<typeof ThreadsSheetView>[0]> = {}) =>
    render(<ThreadsSheetView name="Pulse" threads={THREADS} loaded origins={originChoices(THREADS, true)} origin="all" onOriginChange={() => {}} olderLeft={false} loadingOlder={false} onLoadOlder={() => {}} onOpen={() => {}} onNew={() => {}} onClose={() => {}} {...props} />)

// The sheet as its screen holds it: the origin picked narrows the threads it is given.
function FilteredSheet({ threads, complete }: { threads: ThreadItem[]; complete: boolean }) {
    const [origin, setOrigin] = useState<OriginChoice>('all')
    return <ThreadsSheetView name="Pulse" threads={threadsFrom(threads, origin)} loaded origins={originChoices(threads, complete)} origin={origin} onOriginChange={setOrigin} olderLeft={!complete} loadingOlder={false} onLoadOlder={() => {}} onOpen={() => {}} onNew={() => {}} onClose={() => {}} />
}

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

    describe('filtered by what started each thread', () => {
        const MIXED = [...THREADS, thread('w', 'New Stripe payout', 'idle', 'trigger'), thread('r', 'Monday digest', 'idle', 'schedule')]

        it('offers no filter while every thread comes from one origin', async () => {
            await renderSheet()
            expect(screen.queryByText(/^All threads/)).toBeNull()
        })

        it('offers the origins the list holds, with how many threads each started', async () => {
            await render(<FilteredSheet threads={MIXED} complete />)
            expect(screen.getByText('All threads · 5 (on)')).toBeTruthy()
            expect(screen.getByText('Chats · 3')).toBeTruthy()
            expect(screen.getByText('Routines · 1')).toBeTruthy()
            expect(screen.getByText('Webhooks · 1')).toBeTruthy()
            expect(screen.queryByText(/^Coworkers/)).toBeNull()
        })

        it('offers every origin, uncounted, while older threads are left on the hub', async () => {
            await render(<FilteredSheet threads={THREADS} complete={false} />)
            expect(screen.getByText('All threads (on)')).toBeTruthy()
            for (const origin of ['Chats', 'Routines', 'Webhooks', 'Coworkers']) expect(screen.getByText(origin)).toBeTruthy()
        })

        it('keeps only the threads a webhook started, then all of them again', async () => {
            await render(<FilteredSheet threads={MIXED} complete />)
            await fireEvent.press(screen.getByText('Webhooks · 1'))
            expect(screen.getByLabelText('Open thread New Stripe payout')).toBeTruthy()
            expect(screen.queryByLabelText('Open thread Monday digest')).toBeNull()
            expect(screen.queryByLabelText('Open thread Reply to Qonto')).toBeNull()
            expect(screen.getByLabelText('Filter threads by origin, Webhooks')).toBeTruthy()

            await fireEvent.press(screen.getByText('All threads · 5'))
            expect(screen.getByLabelText('Open thread Monday digest')).toBeTruthy()
            expect(screen.getByLabelText('Filter threads by origin, All threads')).toBeTruthy()
        })

        it('says so when the origin picked started no thread', async () => {
            await render(<FilteredSheet threads={THREADS} complete={false} />)
            await fireEvent.press(screen.getByText('Coworkers'))
            expect(screen.getByText('No threads from this origin')).toBeTruthy()
            expect(screen.queryByText('No threads yet')).toBeNull()
        })
    })
})
