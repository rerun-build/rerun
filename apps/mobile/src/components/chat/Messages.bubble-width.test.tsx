import { render, screen } from '@testing-library/react-native'
import { StyleSheet } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'

import { AssistantMessage } from './Messages'

jest.mock('@/config/environment', () => ({ environment: { apiUrl: 'https://hub.test' } }))
jest.mock('@/auth/AuthProvider', () => ({ AuthProvider: ({ children }: { children: unknown }) => children, useAuth: () => ({ status: 'signedIn', workspaceId: 1, caller: {} }), useWorkspacePermissions: () => new Set(), useCan: () => false }))
jest.mock('@/data/useWorkspaceAgents', () => ({ useWorkspaceAgents: () => ({ agents: [], loading: false }) }))
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null, Circle: () => null, Rect: () => null, G: () => null }))

type Style = { maxWidth?: unknown; flexDirection?: string }
type Node = ReturnType<typeof screen.getByText>
const styleOf = (node: Node): Style => (StyleSheet.flatten(node.props.style) ?? {}) as Style

// Jest runs no layout: this pins where the width cap sits. A percentage resolves against its parent,
// so on a view inside a content-sized one it shrinks the bubble below its own text ("O / K").
function capsFromTextToRow(text: string) {
    const caps: unknown[] = []
    let node: Node | null = screen.getByText(text)
    while (node && styleOf(node).flexDirection !== 'row') {
        if (typeof node.type === 'string' && styleOf(node).maxWidth !== undefined) caps.push(styleOf(node).maxWidth)
        node = node.parent
    }
    return { caps, row: node }
}

describe('an assistant bubble', () => {
    it('caps its width against the full row, so a short reply stays on one line', async () => {
        await render(
            <GestureHandlerRootView>
                <AssistantMessage text="OK" showActions={false} messageId="m1" />
            </GestureHandlerRootView>
        )
        const { caps, row } = capsFromTextToRow('OK')
        expect(row).not.toBeNull()
        expect(caps).toEqual(['88%'])
    })
})
