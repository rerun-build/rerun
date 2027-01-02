import { render, screen } from '@testing-library/react-native'

import { CoworkerRow } from '@/components/home/CoworkerRow'

// The swipe itself needs the native gesture handler: drawn here as the row beside its action.
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => {
    const { forwardRef } = jest.requireActual('react')
    const { View } = jest.requireActual('react-native')
    return forwardRef(({ children, renderRightActions }: { children: React.ReactNode; renderRightActions: (progress: { value: number }) => React.ReactNode }, _ref: unknown) => (
        <View>
            {children}
            {renderRightActions({ value: 1 })}
        </View>
    ))
})

const row = (status: 'idle' | 'waiting_human' | 'working' | 'error', state: Parameters<typeof CoworkerRow>[0]['state'], count = 0) => <CoworkerRow coworker={{ id: 'scout', kind: 'coworker', name: 'Scout', status }} state={state} count={count} line="Sent 3 leads" minutesAgo={5} onPress={() => {}} />

describe('CoworkerRow', () => {
    it("keeps the swipe's pin action away from TalkBack and VoiceOver: the row is reached by its swipe", async () => {
        await render(<CoworkerRow coworker={{ id: 'scout', kind: 'coworker', name: 'Scout', status: 'idle' }} state="rest" count={0} line="Sent 3 leads" minutesAgo={5} onPress={() => {}} pin={{ pinned: false, onToggle: () => {} }} />)
        const action = screen.getByText('Pin', { includeHiddenElements: true })
        const hidden = (node: typeof action | null): typeof action | null => (!node ? null : node.props.accessibilityElementsHidden ? node : hidden(node.parent))
        expect(hidden(action)?.props.importantForAccessibility).toBe('no-hide-descendants')
    })

    it('says where it stands once, in the chip, and keeps the line for what it is about', async () => {
        await render(row('waiting_human', 'waiting'))
        expect(screen.getByText('Your turn')).toBeTruthy()
        expect(screen.getByText('Sent 3 leads')).toBeTruthy()
        expect(screen.getByRole('button').props.accessibilityValue).toEqual({ text: 'Your turn' })
    })

    it('counts the results nobody opened, up to 99', async () => {
        await render(row('idle', 'done', 120))
        expect(screen.getByText('99+')).toBeTruthy()
        expect(screen.getByRole('button').props.accessibilityValue).toEqual({ text: '120 results not opened yet' })
    })

    it('shows no chip at rest', async () => {
        await render(row('idle', 'rest'))
        expect(screen.queryByText('Your turn')).toBeNull()
        expect(screen.getByRole('button').props.accessibilityValue?.text).toBeUndefined()
    })

    it('says what the coworker does right now in place of the line, and comes back to it once nobody knows', async () => {
        const working = (activity?: Parameters<typeof CoworkerRow>[0]['activity']) => <CoworkerRow coworker={{ id: 'scout', kind: 'coworker', name: 'Scout', status: 'working' }} state="working" count={0} line="Find 50 leads" activity={activity} minutesAgo={5} onPress={() => {}} />
        const { rerender } = await render(working({ act: 'searching', label: 'Searching the web' }))
        expect(screen.getByText('Working')).toBeTruthy()
        expect(screen.getAllByText('Searching the web', { includeHiddenElements: true }).length).toBeGreaterThan(0)
        expect(screen.queryByText('Find 50 leads')).toBeNull()
        expect(screen.getByRole('button').props.accessibilityLabel).toBe('Scout, Searching the web')

        await rerender(working())
        expect(screen.getByText('Find 50 leads')).toBeTruthy()
        expect(screen.getByRole('button').props.accessibilityLabel).toBe('Scout, Find 50 leads')
    })

    it('leaves an activity read before the coworker stopped out of the row', async () => {
        await render(<CoworkerRow coworker={{ id: 'scout', kind: 'coworker', name: 'Scout', status: 'idle' }} state="done" count={1} line="Sent 3 leads" activity={{ act: 'writing', label: 'Writing' }} minutesAgo={5} onPress={() => {}} />)
        expect(screen.getByText('Sent 3 leads')).toBeTruthy()
        expect(screen.queryByText('Writing', { includeHiddenElements: true })).toBeNull()
    })
})
