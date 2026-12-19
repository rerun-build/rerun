import type { RouteChoice } from '@rerun/contracts'
import { fireEvent, render, screen } from '@testing-library/react-native'

import { CallEndDivider, ForkedFromDivider, RouteDivider, routeModelKey } from './RunOrigins'

jest.mock('@/config/environment', () => ({ environment: { apiUrl: 'https://hub.test' } }))
jest.mock('@/auth/AuthProvider', () => ({ AuthProvider: ({ children }: { children: unknown }) => children, useAuth: () => ({ status: 'signedIn', workspaceId: 1, caller: {} }), useWorkspacePermissions: () => new Set(), useCan: () => false }))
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

    // RER-1371: a custom endpoint whose ids are UUIDs names its models in its own list.
    it("names a custom endpoint's model as the hub does, by its id otherwise", async () => {
        const uuid = '37f691dd-4788-4041-b199-ed083b8e3636'
        const choice: RouteChoice = { ...fallback('cnx-custom'), provider: 'custom', model: uuid }
        const names = new Map([['cnx-custom', 'NeuroBlock']])
        const { rerender } = await render(<RouteDivider choice={choice} connectionNames={names} modelNames={new Map([[routeModelKey('cnx-custom', uuid), 'Operador Rerun 20261216']])} />)
        expect(screen.getByText(/Operador Rerun 20261216 on NeuroBlock/)).toBeTruthy()
        await rerender(<RouteDivider choice={choice} connectionNames={names} modelNames={new Map()} />)
        expect(screen.getByText(new RegExp(`${uuid} on NeuroBlock`))).toBeTruthy()
    })
})

describe('ForkedFromDivider', () => {
    it('names the thread it came from and opens it', async () => {
        const onOpen = jest.fn()
        await render(<ForkedFromDivider from={{ sessionId: 's-origin', title: 'Weekly agency follow-up' }} onOpen={onOpen} />)
        expect(screen.getByText('Forked from')).toBeTruthy()
        expect(screen.getByText('Weekly agency follow-up')).toBeTruthy()
        fireEvent.press(screen.getByText('Open'))
        expect(onOpen).toHaveBeenCalledWith('s-origin')
    })
})

// RER-1303: a coworker woken because a task it sent another one failed.
describe('CallEndDivider', () => {
    it('names the coworker and what became of the task, the report a tap away', async () => {
        await render(<CallEndDivider end={{ coworker: 'Enrich and Sync', callSessionId: 's-call', state: 'failed', report: 'It ran out of credits.' }} owner={null} />)
        expect(screen.getByText('Enrich and Sync')).toBeTruthy()
        expect(screen.getByText('Failed')).toBeTruthy()
        fireEvent.press(screen.getByText('View report'))
        expect(await screen.findByText(/It ran out of credits/)).toBeTruthy()
    })
})
