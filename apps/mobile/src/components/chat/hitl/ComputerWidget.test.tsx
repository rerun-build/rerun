import { fireEvent, render, screen, waitFor } from '@testing-library/react-native'

import { allowOnComputer } from '@/api/computers'
import { showActionSheet } from '@/components/ui/system-dialogs'

import { ComputerWidget } from './ComputerWidget'

const mockDecisionHaptic = jest.fn()
jest.mock('@/lib/decision-haptics', () => ({ decisionHaptic: (approved: boolean) => mockDecisionHaptic(approved) }))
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

    it('keeps the app until tonight before answering yes', async () => {
        jest.mocked(showActionSheet).mockImplementation((_request, onSelect) => onSelect(1))
        const card = props({ computerId: 'c1', always: null, window: WINDOW, lasting })
        await render(<ComputerWidget {...card} />)
        await fireEvent.press(screen.getByLabelText('Allow for longer'))
        await waitFor(() => expect(card.onAnswer).toHaveBeenCalled())
        expect(jest.mocked(showActionSheet).mock.calls[0][0]).toMatchObject({ title: 'All Conductor windows', options: ['For 1 hour', 'Until tonight', 'Always', 'Cancel'] })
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

// RER-1388: the card that starts one MCP server, its launch kept on the computer before the yes.
describe('ComputerWidget for the launch of an MCP server', () => {
    const launch = { server: 'proton-diag', executable: '/opt/homebrew/bin/python3', args: ['diagnose.py', '--arg'], env: [{ name: 'BRIDGE_PASSWORD', fromVault: true }, { name: 'BRIDGE_HOST', fromVault: false, value: '127.0.0.1' }] }
    const mcpInput = { computer: '#abder-mbp', reason: 'Diagnose the bridge', mcp: 'proton-diag', v: 3 }
    const card = () => ({ ...props({ computerId: 'c1', always: null, mcpLaunch: launch }), pending: { kind: 'computer' as const, toolCallId: 'call-2', input: mcpInput, output: { status: 'delivered', card: { computerId: 'c1', always: null, mcpLaunch: launch } } } })

    beforeEach(() => jest.clearAllMocks())

    it('shows the exact launch with the Vault secret hidden, and keeps it before answering yes', async () => {
        const answered = card()
        await render(<ComputerWidget {...answered} />)
        expect(screen.getByText('Start proton-diag on #abder-mbp?')).toBeTruthy()
        expect(screen.getByText('/opt/homebrew/bin/python3')).toBeTruthy()
        expect(screen.getByText('--arg')).toBeTruthy()
        expect(screen.getByLabelText('Hidden value')).toBeTruthy()
        expect(screen.getByText('127.0.0.1')).toBeTruthy()
        await fireEvent.press(screen.getByLabelText('Allow this launch'))
        await waitFor(() => expect(answered.onAnswer).toHaveBeenCalled())
        expect(allowOnComputer).toHaveBeenCalledWith({ accessToken: 't', workspaceId: 7 }, 'c1', { kind: 'mcp', ...launch })
        expect(answered.onAnswer.mock.calls[0][0]).toMatch(/^Computer access: \*\*APPROVED\*\* — #abder-mbp\n\n/)
        expect(mockDecisionHaptic.mock.calls).toEqual([[true]])
    })

    it('answers nothing when the computer could not keep the launch', async () => {
        jest.mocked(allowOnComputer).mockRejectedValueOnce(new Error('offline'))
        const answered = card()
        await render(<ComputerWidget {...answered} />)
        await fireEvent.press(screen.getByLabelText('Allow this launch'))
        await waitFor(() => expect(screen.getByText('Not saved on the computer. Try again.')).toBeTruthy())
        expect(answered.onAnswer).not.toHaveBeenCalled()
        expect(mockDecisionHaptic).not.toHaveBeenCalled()
    })

    it('only says no when its launch cannot be read, never the card of the commands', async () => {
        const unreadable = { ...card(), pending: { ...card().pending, output: { status: 'delivered', card: { computerId: 'c1', always: null, mcpLaunch: { server: 'proton-diag' } } } } }
        await render(<ComputerWidget {...unreadable} />)
        expect(screen.getByText('Start proton-diag on #abder-mbp?')).toBeTruthy()
        expect(screen.queryByLabelText('Allow this launch')).toBeNull()
        expect(screen.queryByLabelText('Allow once')).toBeNull()
        await fireEvent.press(screen.getByLabelText('Deny'))
        expect(unreadable.onAnswer.mock.calls[0][0]).toMatch(/^Computer access: \*\*DECLINED\*\* — #abder-mbp/)
        expect(allowOnComputer).not.toHaveBeenCalled()
    })

    it('marks an argument that reads a variable', async () => {
        const withVariable = { ...launch, args: ['--token', '${API_TOKEN}'] }
        const answered = { ...card(), pending: { ...card().pending, output: { status: 'delivered', card: { computerId: 'c1', always: null, mcpLaunch: withVariable } } } }
        await render(<ComputerWidget {...answered} />)
        expect(screen.getByText('${API_TOKEN}')).toBeTruthy()
    })
})
