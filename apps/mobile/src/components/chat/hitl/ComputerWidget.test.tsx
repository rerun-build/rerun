import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'

import { allowOnComputer } from '@/api/computers'
import { showActionSheet } from '@/components/ui/system-dialogs'

import { ComputerWidget } from './ComputerWidget'

jest.mock('@/lib/haptics', () => ({ selectionAsync: jest.fn() }))
jest.mock('@/components/ui/BorderBeam', () => ({ BorderBeam: () => null }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 't' }, me: { workspace: { id: 7 } } }) }))
jest.mock('@/api/computers', () => ({ allowOnComputer: jest.fn().mockResolvedValue(undefined) }))
jest.mock('@/components/ui/system-dialogs', () => ({ showActionSheet: jest.fn() }))

const WINDOW = { id: 'w1', app: 'Conductor', title: 'rerun-oss · release' }
const input = { computer: '#lea-mbp', reason: 'I check the release every 10 minutes', screen: { app: 'Conductor', window: 'release' }, v: 2 }
const props = (card: Record<string, unknown>) => ({ pending: { kind: 'computer' as const, toolCallId: 'call-1', input, output: { status: 'delivered', card } }, onAnswer: jest.fn(), onDismiss: jest.fn(), agentId: 'a1', coworkerName: 'Julia', webUrl: 'https://app.test/c/1' })
const lasting = { agentId: 'a1', agentName: 'Julia', routines: true }

// RER-1098: the card for one window of the screen, answered from the app.
describe('ComputerWidget for a window of the screen', () => {
    beforeEach(() => {
        jest.clearAllMocks()
        jest.mocked(showActionSheet).mockReset()
    })

    it('shows the window and allows it once, keeping nothing', async () => {
        const card = props({ computerId: 'c1', always: null, window: WINDOW, lasting })
        await render(<ComputerWidget {...card} />)
        expect(screen.getByText('Julia wants to use Conductor on #lea-mbp')).toBeTruthy()
        expect(screen.getByText('rerun-oss · release')).toBeTruthy()
        await fireEvent.press(screen.getByLabelText('Allow once'))
        expect(card.onAnswer.mock.calls[0][0]).toMatch(/^Computer access: \*\*APPROVED\*\* — #lea-mbp\n\n/)
        expect(allowOnComputer).not.toHaveBeenCalled()
    })

    it('keeps the window until tonight before answering yes', async () => {
        jest.mocked(showActionSheet).mockImplementation((_request, onSelect) => onSelect(1))
        const card = props({ computerId: 'c1', always: null, window: WINDOW, lasting })
        await render(<ComputerWidget {...card} />)
        await fireEvent.press(screen.getByLabelText('Allow for longer'))
        await waitFor(() => expect(card.onAnswer).toHaveBeenCalled())
        expect(jest.mocked(showActionSheet).mock.calls[0][0].options).toEqual(['For 1 hour', 'Until tonight', 'Always', 'Cancel'])
        const tonight = new Date()
        tonight.setHours(23, 59, 0, 0)
        expect(allowOnComputer).toHaveBeenCalledWith({ accessToken: 't', workspaceId: 7 }, 'c1', { kind: 'window', agentId: 'a1', agentName: 'Julia', app: 'Conductor', title: 'rerun-oss · release', until: tonight.toISOString() })
        expect(card.onAnswer.mock.calls[0][0]).toMatch(/APPROVED/)
    })

    it('warns that routines will not use it on a computer that only works while someone is in a chat', async () => {
        await render(<ComputerWidget {...props({ computerId: 'c1', always: null, window: WINDOW, lasting: { ...lasting, routines: false } })} />)
        expect(screen.getByText('Routines still won’t use it: this computer only works while someone is in a chat')).toBeTruthy()
    })

    it('offers no longer yes when the engine that raised the card cannot keep it', async () => {
        await render(<ComputerWidget {...props({ computerId: 'c1', always: null, window: WINDOW })} />)
        expect(screen.queryByLabelText('Allow for longer')).toBeNull()
        expect(screen.getByLabelText('Allow once')).toBeTruthy()
    })

    it('declines in one tap', async () => {
        const card = props({ computerId: 'c1', always: null, window: WINDOW, lasting })
        await render(<ComputerWidget {...card} />)
        await fireEvent.press(screen.getByLabelText('Deny'))
        expect(card.onAnswer.mock.calls[0][0]).toMatch(/^Computer access: \*\*DECLINED\*\*/)
    })
})
