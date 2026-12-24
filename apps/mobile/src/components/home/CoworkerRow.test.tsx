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
})
