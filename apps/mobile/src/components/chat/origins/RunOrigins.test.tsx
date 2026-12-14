import type { RouteChoice } from '@rerun/contracts'
import { render, screen } from '@testing-library/react-native'

import { RouteDivider } from './RunOrigins'

jest.mock('@/config/environment', () => ({ environment: { apiUrl: 'https://hub.test' } }))
jest.mock('@/auth/AuthProvider', () => ({ AuthProvider: ({ children }: { children: unknown }) => children, useAuth: () => ({ status: 'signedIn', workspaceId: 1, caller: {} }), useIsWorkspaceAdmin: () => false }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }))

const NAMES = new Map([
    ['cnx-chatgpt', 'ChatGPT'],
    ['cnx-openai', 'OpenAI'],
])
const fallback = (connectionId: string): RouteChoice => ({ name: null, status: 'low-confidence', boundary: 'first-message', connectionId, provider: 'openai', model: 'gpt-6-astra', effort: null, confidence: 0.83, criterion: null })

// RER-1101: a ChatGPT plan and an OpenAI key both serve GPT-6 Astra. The line read "GPT-6 Astra" for
// either, so a chat billed to an OpenAI key with no credit left looked like it ran on the plan.
describe('RouteDivider', () => {
    it('names the connection the chat runs through', async () => {
        await render(<RouteDivider choice={fallback('cnx-openai')} connectionNames={NAMES} />)
        expect(screen.getByText(/GPT-6 Astra on OpenAI/)).toBeTruthy()
    })

    it('keeps the model alone when the connection is not known', async () => {
        await render(<RouteDivider choice={fallback('cnx-gone')} connectionNames={NAMES} />)
        expect(screen.getByText(/GPT-6 Astra/)).toBeTruthy()
        expect(screen.queryByText(/ on /)).toBeNull()
    })
})
