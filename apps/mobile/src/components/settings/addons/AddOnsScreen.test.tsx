import type { PaidAppView } from '@rerun/contracts'
import { fireEvent, render, screen } from '@testing-library/react-native'

import { readPaidApp } from '@/api/paid-apps'
import type { Connector } from '@/components/connectors/connectors-model'
import { openConnector } from '@/components/connectors/door-actions'
import { AddOnsScreen } from '@/components/settings/addons/AddOnsScreen'
import { addOnsOf } from '@/components/settings/addons/useAddOns'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() }, useNavigation: () => ({ getState: () => ({ index: 1 }) }), useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]) }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('@/api/paid-apps', () => ({ readPaidApp: jest.fn() }))
jest.mock('@/components/connectors/door-actions', () => ({ openConnector: jest.fn() }))

const app = (slug: string, name: string, extra: Partial<Connector> = {}): Connector => ({ slug, name, category: 'other', summary: '', can: '', icon: null, featuredRank: null, requiresSecrets: false, authMethods: null, installStatus: null, paidApp: null, usagePrice: null, ...extra })
const CATALOG: Connector[] = [app('notion', 'Notion'), app('x', 'X', { usagePrice: { operation: 'post', billedMicros: 20_000 } }), app('linkedin-pro', 'LinkedIn Pro', { paidApp: 'linkedin' }), app('slack-pro', 'Slack Pro', { paidApp: 'slack' }), app('whatsapp-pro', 'WhatsApp Pro', { paidApp: 'whatsapp' })]
const mockDoor = { caller: { accessToken: 'token', workspaceId: 7 }, connectors: CATALOG as Connector[] | null, failed: false, vault: null, entriesOf: () => [], rowStateOf: () => ({ action: 'add', detail: null }), reload: jest.fn() }
jest.mock('@/components/connectors/useConnectors', () => ({ useConnectors: () => mockDoor }))

const view = (statuses: string[]) => ({ connections: statuses.map((status, index) => ({ id: String(index), status, agents: [] })) }) as unknown as PaidAppView

beforeEach(() => {
    mockDoor.connectors = CATALOG
    jest.mocked(openConnector).mockReset()
    jest.mocked(readPaidApp).mockImplementation(async (_caller, slug) => view(slug === 'linkedin' ? ['connected', 'paused', 'connecting'] : slug === 'slack' ? ['connected', 'needs_reconnect'] : []))
})

describe('the add-ons of the settings', () => {
    it('lists the paid apps in the order of the web menu, then X, out of the catalog', () => {
        expect(addOnsOf(CATALOG).map(connector => connector.slug)).toEqual(['linkedin-pro', 'whatsapp-pro', 'slack-pro', 'x'])
        expect(addOnsOf([app('notion', 'Notion')])).toEqual([])
    })

    it('counts the connected accounts of a paid app, keeps the hint of the others, and opens each', async () => {
        await render(<AddOnsScreen />)
        expect(await screen.findByText('2 connected')).toBeTruthy()
        expect(screen.getByText('1 signed out')).toBeTruthy()
        expect(screen.getByText('Post on X, paid per post')).toBeTruthy()
        await fireEvent.press(screen.getByLabelText('X, Post on X, paid per post'))
        expect(openConnector).toHaveBeenCalledWith(mockDoor, null, CATALOG[1])
    })
})
