import { render, screen } from '@testing-library/react-native'
import { StyleSheet, type ViewStyle } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'

import { ChatLookPreview, DEFAULT_CHAT_LOOK } from '@/lib/chat-look'

import { AssistantMessage } from './Messages'

jest.mock('@/config/environment', () => ({ environment: { apiUrl: 'https://hub.test' } }))
jest.mock('@/auth/AuthProvider', () => ({ AuthProvider: ({ children }: { children: unknown }) => children, useAuth: () => ({ status: 'signedIn', workspaceId: 1, caller: {} }), useWorkspacePermissions: () => new Set(), useCan: () => false }))
jest.mock('@/data/useWorkspaceAgents', () => ({ useWorkspaceAgents: () => ({ agents: [], loading: false }) }))
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null, Circle: () => null, Rect: () => null, G: () => null }))

const REPORT = 'Here it is.\n\n## Links\n\nUp since October.\n\n| City | Links |\n| --- | --- |\n| Lyon | 212 |\n\n```sh\npnpm build\n```'

type Node = ReturnType<typeof screen.getByText>

function stylesAbove(text: string): ViewStyle[] {
    const styles: ViewStyle[] = []
    for (let node: Node | null = screen.getByText(text); node; node = node.parent) if (typeof node.type === 'string') styles.push((StyleSheet.flatten(node.props.style) ?? {}) as ViewStyle)
    return styles
}

const show = (text: string, answerBubbles: boolean) =>
    render(
        <GestureHandlerRootView>
            <ChatLookPreview look={{ ...DEFAULT_CHAT_LOOK, answerBubbles }}>
                <AssistantMessage text={text} showActions={false} messageId="m1" />
            </ChatLookPreview>
        </GestureHandlerRootView>
    )

const onSurface = (text: string) => stylesAbove(text).some(style => style.borderRadius === 20 && !!style.backgroundColor)

const RULED = 'Before.\n\n---\n\nAfter.'

describe('an answer with its bubbles', () => {
    it('lets the gap between two bubbles stand for a rule', async () => {
        await show(RULED, true)
        expect(screen.getByText('After.')).toBeTruthy()
        expect(screen.queryByTestId('answer-rule')).toBeNull()
    })

    it('draws each section, table and code block on the grey surface', async () => {
        await show(REPORT, true)
        for (const text of ['Here it is.', 'Up since October.', 'Lyon', 'sh']) expect(onSurface(text)).toBe(true)
    })
})

describe('an answer without bubbles', () => {
    it('writes a short answer straight on the page, as wide as the thread', async () => {
        await show('OK', false)
        expect(onSurface('OK')).toBe(false)
        expect(stylesAbove('OK').some(style => style.maxWidth === '88%')).toBe(false)
    })

    it('writes a long one the same way, a table and a code block in one outline', async () => {
        await show(REPORT, false)
        for (const text of ['Here it is.', 'Up since October.', 'Lyon', 'sh']) expect(onSurface(text)).toBe(false)
        expect(stylesAbove('Lyon').some(style => style.borderWidth === 1 && style.borderRadius === 12)).toBe(true)
    })

    it('draws the rule written between two sections', async () => {
        await show(RULED, false)
        expect(screen.getAllByTestId('answer-rule')).toHaveLength(1)
    })

    it('leaves more room before a heading than before a table', async () => {
        await show(REPORT, false)
        expect(stylesAbove('Up since October.')).toContainEqual(expect.objectContaining({ marginTop: 28 }))
        expect(stylesAbove('Lyon')).toContainEqual(expect.objectContaining({ marginTop: 12 }))
    })
})
