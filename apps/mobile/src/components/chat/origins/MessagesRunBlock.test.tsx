import type { TriggeringMessage } from '@rerun/contracts'
import { render, screen } from '@testing-library/react-native'

import { MessagesRunBlock } from './MessagesRunBlock'

jest.mock('@/config/environment', () => ({ environment: { apiUrl: 'https://hub.test' } }))
jest.mock('@/auth/AuthProvider', () => ({ AuthProvider: ({ children }: { children: unknown }) => children, useAuth: () => ({ status: 'signedIn', workspaceId: 1, caller: {} }), useWorkspacePermissions: () => new Set(), useCan: () => false }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }))

const message: TriggeringMessage = { computer: '#studio', conversation: { id: 'chat-1', name: 'Jordan', group: false }, from: { handle: 'jordan@example.com', name: 'Jordan' }, service: 'iMessage', text: 'Can we move to 3 pm?', attachments: [] }

describe('MessagesRunBlock', () => {
    it('shows who wrote and what, never the payload', async () => {
        await render(<MessagesRunBlock message={message} />)
        expect(screen.getByText('iMessage received')).toBeTruthy()
        expect(screen.getAllByText('Jordan')).toHaveLength(1)
        expect(screen.getByText('Can we move to 3 pm?')).toBeTruthy()
    })

    it('names the group and its sender, and a message that is only a picture', async () => {
        await render(<MessagesRunBlock message={{ ...message, conversation: { id: 'chat-2', name: 'Launch', group: true }, text: '', attachments: ['IMG_1.heic'] }} />)
        expect(screen.getByText('Launch')).toBeTruthy()
        expect(screen.getByText('Jordan')).toBeTruthy()
        expect(screen.getByText('1 attachment')).toBeTruthy()
    })
})
