import { render, screen } from '@testing-library/react-native'
import type { UIMessage } from 'ai'
import { GestureHandlerRootView } from 'react-native-gesture-handler'

import { MessageView } from './MessageView'
import { stepGroupShowsActivity } from './run-phase'

jest.mock('@/config/environment', () => ({ environment: { apiUrl: 'https://hub.test' } }))
jest.mock('@/auth/AuthProvider', () => ({ AuthProvider: ({ children }: { children: unknown }) => children, useAuth: () => ({ status: 'signedIn', workspaceId: 1, caller: {} }), useWorkspacePermissions: () => new Set(), useCan: () => false }))
jest.mock('@/data/useWorkspaceAgents', () => ({ useWorkspaceAgents: () => ({ agents: [], loading: false }) }))
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null, Circle: () => null, Rect: () => null, G: () => null }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('./ChatFace', () => {
    const { Text } = jest.requireActual('react-native')
    return { ChatFace: ({ act }: { act: string }) => <Text>{`face ${act}`}</Text> }
})

type Part = UIMessage['parts'][number]
const tool = (toolName: string, state: 'input-available' | 'output-available') => ({ type: 'dynamic-tool', toolName, toolCallId: `${toolName}-1`, state, input: {}, output: {} }) as unknown as Part
const text = (state: 'streaming' | 'done'): Part => ({ type: 'text', text: 'Here it is.', state })
const answer = (...parts: Part[]): UIMessage => ({ id: 'a1', role: 'assistant', parts })

// Whether the line under the thread shows the coworker is decided as ConversationPane does.
async function facesOf(message: UIMessage, { running, awaitsReply = false }: { running: boolean; awaitsReply?: boolean }) {
    const coworkerBelow = running && !stepGroupShowsActivity(message)
    const { unmount } = await render(
        <GestureHandlerRootView>
            <MessageView message={message} isLastAssistant running={running} coworkerBelow={coworkerBelow} awaitsReply={awaitsReply} agentId="agent-1" fileOwner={null} coworkerName="Nora" hiddenCallId={null} />
        </GestureHandlerRootView>
    )
    const inSteps = screen.queryAllByText(/^face /).map(face => String(face.props.children))
    await unmount()
    return { inSteps, coworkerBelow }
}

describe('the coworker in its thread', () => {
    it('stands beside the step it is taking, doing what the step does', async () => {
        expect(await facesOf(answer(tool('web_search', 'output-available'), tool('shell_exec', 'input-available')), { running: true })).toEqual({ inSteps: ['face running'], coworkerBelow: false })
    })

    it('leaves its steps for the line under the thread, never on both', async () => {
        expect(await facesOf(answer(tool('web_search', 'output-available')), { running: true })).toEqual({ inSteps: [], coworkerBelow: true })
        expect(await facesOf(answer(tool('web_search', 'output-available'), text('streaming')), { running: true })).toEqual({ inSteps: [], coworkerBelow: true })
    })

    it('draws no step for the emoji it sets, alone or before its words', async () => {
        for (const message of [answer(tool('react_to_message', 'output-available')), answer(tool('react_to_message', 'output-available'), text('done'))]) {
            expect(await facesOf(message, { running: false })).toEqual({ inSteps: [], coworkerBelow: false })
        }
    })

    it('draws nothing of the thoughts that only led to an emoji, and keeps them beside an answer', async () => {
        const thought = { type: 'reasoning', text: 'They only say thanks.', state: 'done' } as Part
        const reaction = { ...tool('react_to_message', 'output-available'), input: { emoji: '👍' } } as Part
        expect(await facesOf(answer(thought, reaction), { running: false })).toEqual({ inSteps: [], coworkerBelow: false })
        expect(await facesOf(answer(thought, reaction, text('done')), { running: false })).toEqual({ inSteps: ['face rest'], coworkerBelow: false })
    })

    it('comes back beside its last steps once the run is over', async () => {
        const done = answer(tool('fs_read', 'output-available'), text('done'), tool('web_search', 'output-available'), text('done'))
        expect(await facesOf(done, { running: false })).toEqual({ inSteps: ['face rest'], coworkerBelow: false })
        expect(await facesOf(done, { running: false, awaitsReply: true })).toEqual({ inSteps: ['face waiting'], coworkerBelow: false })
    })
})
