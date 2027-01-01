import mobileChat from '@rerun/i18n/messages/en/mobileChat.json'
import mobileSteps from '@rerun/i18n/messages/en/mobileSteps.json'
import tools from '@rerun/i18n/messages/en/tools.json'
import { fireEvent, render, screen } from '@testing-library/react-native'
import type { UIMessage } from 'ai'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { IntlProvider } from 'use-intl'

import { MessageView } from './MessageView'

jest.mock('@/config/environment', () => ({ environment: { apiUrl: 'https://hub.test' } }))
jest.mock('@/auth/AuthProvider', () => ({ AuthProvider: ({ children }: { children: unknown }) => children, useAuth: () => ({ status: 'signedIn', workspaceId: 1, caller: {} }), useWorkspacePermissions: () => new Set(), useCan: () => false }))
jest.mock('@/data/useWorkspaceAgents', () => ({ useWorkspaceAgents: () => ({ agents: [], loading: false }) }))
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null, Circle: () => null, Rect: () => null, G: () => null }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('./ChatFace', () => ({ ChatFace: () => null }))

const FILL = { steps: [{ action: 'fill', name: 'Name', value: 'Marie' }, { action: 'choose', name: 'Reason', value: 'Holiday' }] }

async function open(output: string, toolName = 'browser_fill', input: unknown = FILL) {
    const message = { id: 'a1', role: 'assistant', parts: [{ type: 'dynamic-tool', toolName, toolCallId: 'fill-1', state: 'output-available', input, output }] } as unknown as UIMessage
    await render(
        <GestureHandlerRootView>
            <IntlProvider locale="en" messages={{ mobileChat, mobileSteps, tools } as never} onError={() => {}} getMessageFallback={({ key }) => key}>
                <MessageView message={message} isLastAssistant running={false} coworkerBelow={false} awaitsReply={false} agentId="agent-1" fileOwner={null} coworkerName="Nora" hiddenCallId={null} />
            </IntlProvider>
        </GestureHandlerRootView>,
    )
    await fireEvent.press(screen.getByRole('button', { expanded: false }))
}

describe('a page a coworker filled in', () => {
    it('reads one line per field, with what it holds or why it stopped', async () => {
        await open(JSON.stringify({ status: 'stopped', steps: [{ kind: 'fill', target: 'Name', value: 'Marie', status: 'done' }, { kind: 'choose', target: 'Reason', value: 'Holiday', status: 'failed', problem: 'missing' }] }))
        for (const text of ['Name', 'Marie', 'Reason', 'Field not found']) expect(screen.getByText(text)).toBeTruthy()
        expect(screen.queryByText('Filled in a page')).toBeNull()
    })

    it('stays one plain step when nothing in the result reads as a field', async () => {
        await open('The page did not load')
        expect(screen.getByText('Filled in a page')).toBeTruthy()
    })
})

describe('a task a person showed, run again', () => {
    const run = (result: object) => open(JSON.stringify(result), 'task_run', { slug: 'book-leave' })

    it('says why it never started, instead of reading as a task that ran', async () => {
        await run({ status: 'refused', steps: [], cause: 'busy' })
        expect(screen.getByText('The screen was in use')).toBeTruthy()
        expect(screen.queryByText('Ran a task')).toBeNull()
    })

    it('says why it stopped after the fields it filled', async () => {
        await run({ status: 'stopped', steps: [{ kind: 'fill', target: 'Name', value: 'Marie', status: 'done' }], cause: 'driving', nothingSent: true })
        for (const text of ['Name', 'Someone took over the screen', 'Nothing was sent.']) expect(screen.getByText(text)).toBeTruthy()
    })

    it('leaves it to the field that failed when there is one', async () => {
        await run({ status: 'stopped', steps: [{ kind: 'fill', target: 'Name', status: 'failed', problem: 'missing' }], nothingSent: true })
        expect(screen.getByText('Field not found')).toBeTruthy()
        expect(screen.queryByText('Nothing was sent.')).toBeNull()
    })
})
