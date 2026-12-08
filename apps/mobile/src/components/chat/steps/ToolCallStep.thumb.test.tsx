import mobileChat from '@rerun/i18n/messages/en/mobileChat.json'
import mobileSteps from '@rerun/i18n/messages/en/mobileSteps.json'
import tools from '@rerun/i18n/messages/en/tools.json'
import { fireEvent, render, screen } from '@testing-library/react-native'
import { IntlProvider } from 'use-intl'

import type { FileOwner } from '@/api/files'
import { ToolCallStep } from '@/components/chat/steps/StepGroup'
import { openViewer } from '@/components/viewer/viewer-store'

jest.mock('@/config/environment', () => ({ environment: { apiUrl: 'https://hub.test' } }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: null, me: null }) }))
jest.mock('@/components/viewer/viewer-store', () => ({ openViewer: jest.fn() }))
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null, Circle: () => null, Rect: () => null, G: () => null }))
// The address a picture loads from, written out so the test can read which file it points at.
jest.mock('expo-image', () => {
    const { Text: Label } = jest.requireActual('react-native')
    return { Image: ({ source, onError }: { source: { uri: string }; onError: () => void }) => <Label onPress={onError}>{`image ${source.uri}`}</Label> }
})

const AGENT: FileOwner = { kind: 'agent', agentId: 'agent-1' }

async function show(toolName: string, input: unknown, owner: FileOwner | null, state = 'output-available') {
    await render(
        <IntlProvider locale="en" messages={{ mobileChat, mobileSteps, tools } as never} onError={() => {}} getMessageFallback={({ key }) => key}>
            <ToolCallStep toolName={toolName} state={state} input={input} output="ok" owner={owner} />
        </IntlProvider>,
    )
}

describe('ToolCallStep thumbnail', () => {
    it('shows the picture vision_analyze looked at, read through the hub, and opens it full screen', async () => {
        await show('vision_analyze', { imagePath: 'reports/board.png', prompt: 'What is on it?' }, AGENT)
        expect(screen.getByText('image https://hub.test/api/files/raw?agentId=agent-1&path=reports%2Fboard.png')).toBeTruthy()
        await fireEvent.press(screen.getByLabelText('Open board.png'))
        expect(openViewer).toHaveBeenCalledWith([{ url: 'https://hub.test/api/files/raw?agentId=agent-1&path=reports%2Fboard.png', name: 'board.png', image: true }])
    })

    it('reads the Chief of Staff picture where its conversation keeps its files', async () => {
        await show('vision_analyze', { imagePath: 'a.png' }, { kind: 'foreman', sessionId: 's1' })
        expect(screen.getByText('image https://hub.test/api/foreman/files/raw?sessionId=s1&path=a.png')).toBeTruthy()
    })

    it('waits for the browser screenshot to exist', async () => {
        await show('browser_navigate', { url: 'https://rerun.build', screenshotPath: 'shots/home.png' }, AGENT, 'input-available')
        expect(screen.queryByText(/^image /)).toBeNull()
    })

    it('keeps the icon for a file that is not an image, or with nowhere to read it from', async () => {
        await show('fs_read', { path: 'notes/todo.txt' }, AGENT)
        expect(screen.queryByText(/^image /)).toBeNull()
        await show('vision_analyze', { imagePath: 'reports/board.png' }, null)
        expect(screen.queryByText(/^image /)).toBeNull()
    })

    it('gives the icon back when the picture fails to load', async () => {
        await show('vision_analyze', { imagePath: 'reports/board.png' }, AGENT)
        await fireEvent.press(screen.getByText(/^image /))
        expect(screen.queryByText(/^image /)).toBeNull()
        expect(screen.queryByLabelText('Open board.png')).toBeNull()
    })
})
