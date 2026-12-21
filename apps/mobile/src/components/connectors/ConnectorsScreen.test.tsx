import { fireEvent, render, screen } from '@testing-library/react-native'

import { coworkerRowState, type Connector } from './connectors-model'
import { ConnectorsScreen } from './ConnectorsScreen'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: () => true } }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null, Defs: () => null, LinearGradient: () => null, Stop: () => null, Rect: () => null }))
jest.mock('expo-image', () => ({ Image: () => null }))

const app = (slug: string, name: string, over: Partial<Connector> = {}): Connector => ({ slug, name, category: 'productivity', summary: `${name} for the team`, can: '', icon: null, featuredRank: null, requiresSecrets: false, authMethods: null, installStatus: null, usagePrice: null, ...over })

const CATALOG = [
    app('gmail', 'Gmail', { featuredRank: 1, installStatus: 'active' }),
    app('notion', 'Notion', { featuredRank: 2 }),
    app('slack', 'Slack'),
    app('drive', 'Google Drive'),
    app('sheets', 'Google Sheets'),
    app('docs', 'Google Docs'),
    app('hubspot', 'HubSpot', { category: 'crm' }),
]

const WORDS = { disconnected: 'Disconnected', toConnect: 'To connect' }
const noop = () => {}

function renderScreen(over: Partial<Parameters<typeof ConnectorsScreen>[0]> = {}) {
    return render(
        <ConnectorsScreen
            coworker={null}
            connectors={CATALOG}
            failed={false}
            rowStateOf={connector => coworkerRowState(connector, WORDS)}
            connected={() => null}
            onOpen={noop}
            onSeeAll={noop}
            onRetry={noop}
            onAskRerun={noop}
            onAskChief={noop}
            onBack={noop}
            {...over}
        />
    )
}

describe('Vault and connectors', () => {
    it('shows the featured apps, then each category with "See all" past four apps', async () => {
        const onSeeAll = jest.fn()
        await renderScreen({ onSeeAll })
        expect(screen.getByText('Vault and connectors')).toBeTruthy()
        expect(screen.getByText('Featured')).toBeTruthy()
        expect(screen.getByText('Productivity')).toBeTruthy()
        expect(screen.getByText('CRM')).toBeTruthy()
        await fireEvent.press(screen.getByRole('button', { name: 'See all, Productivity' }))
        expect(onSeeAll).toHaveBeenCalledWith('productivity')
    })

    it('opens an app from its row', async () => {
        const onOpen = jest.fn()
        await renderScreen({ onOpen })
        await fireEvent.press(screen.getByRole('button', { name: 'HubSpot' }))
        expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ slug: 'hubspot' }))
    })

    it('searches as it is typed, and offers to ask for an app it does not know', async () => {
        const onAskChief = jest.fn()
        await renderScreen({ onAskChief })
        await fireEvent.changeText(screen.getByLabelText('Search apps'), 'goo')
        expect(screen.getByText('3 apps')).toBeTruthy()
        await fireEvent.changeText(screen.getByLabelText('Search apps'), 'Doctolib')
        expect(screen.getByText('No app matches “Doctolib”')).toBeTruthy()
        await fireEvent.press(screen.getByText('Ask the Chief of Staff'))
        expect(onAskChief).toHaveBeenCalled()
    })

    it('greys every row for a member who may not add', async () => {
        await renderScreen({ locked: true })
        expect(screen.getByRole('button', { name: 'HubSpot' }).props.accessibilityState).toMatchObject({ disabled: true })
    })
})
