import type { AddonSummary } from '@rerun/contracts'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { router } from 'expo-router'
import { Alert } from 'react-native'

import { fetchAddOns, setAddOnEvents } from '@/api/addons'
import type { Connector } from '@/components/connectors/connectors-model'
import { forgetHub } from '@/data/hub-store'
import { isSwitchDisabled, isSwitchOn } from '@/test/switch'

import { AddOnScreen } from './AddOnScreen'
import { AddOnsScreen } from './AddOnsScreen'
import { addOnsOf } from './CatalogAddOns'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() }, useNavigation: () => ({ getState: () => ({ index: 1 }) }), useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]) }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
const mockCaller = { accessToken: 'token', workspaceId: 7 }
jest.mock('@/auth/useCaller', () => ({ useCaller: () => mockCaller }))
jest.mock('@/auth/AuthProvider', () => ({ useCan: () => true }))
jest.mock('@/components/connectors/door-actions', () => ({ openConnector: jest.fn() }))
jest.mock('@/api/addons', () => ({ fetchAddOns: jest.fn(), setAddOnEvents: jest.fn(), setAddOnCoworker: jest.fn() }))
jest.mock('@/components/settings/email/useCoworkerDomain', () => ({ useCoworkerDomain: () => ({ sharedDomain: 'rerun.email', domain: null, coworkers: [] }) }))
const app = (slug: string, name: string, extra: Partial<Connector> = {}): Connector => ({ slug, name, category: 'other', summary: '', can: '', icon: null, featuredRank: null, requiresSecrets: false, authMethods: null, installStatus: null, paidApp: null, usagePrice: null, ...extra })
const CATALOG: Connector[] = [app('notion', 'Notion'), app('x', 'X', { usagePrice: { operation: 'post', billedMicros: 20_000 } }), app('linkedin-pro', 'LinkedIn Pro', { paidApp: 'linkedin' }), app('slack-pro', 'Slack', { paidApp: 'slack' })]
const mockDoor = { caller: mockCaller, connectors: CATALOG, failed: false, vault: null, entriesOf: () => [], rowStateOf: () => ({ action: 'add', detail: null }), reload: jest.fn() }
jest.mock('@/components/connectors/useConnectors', () => ({ useConnectors: () => mockDoor }))

const addOn = (slug: AddonSummary['slug'], extra: Partial<AddonSummary> = {}): AddonSummary => ({ slug, connected: true, machine: null, accounts: [], everyCoworker: false, coworkers: [], team: [], receivesMail: null, cost: null, ...extra })
const row = (id: string, name: string, extra: Partial<AddonSummary['coworkers'][number]> = {}) => ({ id, name, locked: false, accountId: null, detail: null, events: [], unreached: false, ...extra })

const HUB: AddonSummary[] = [
    addOn('linkedin', { accounts: [{ id: 'a', name: 'Ada', status: 'signedOut' }] }),
    addOn('email', { everyCoworker: true, receivesMail: true, cost: { kind: 'included', rates: [] }, coworkers: [row('nora', 'Nora', { detail: 'nora@rerun.email', events: ['mail'] }), row('scout', 'Scout', { locked: true })] }),
    addOn('meetings', { machine: 'loading', everyCoworker: true }),
    addOn('slack', { accounts: [{ id: 's', name: 'Nora', status: 'connected' }], coworkers: [row('nora', 'Nora', { accountId: 's', events: ['dm'] })] }),
    addOn('telegram', { connected: false }),
    addOn('x', { connected: false, cost: { kind: 'credits', rates: [{ key: 'post', credits: 1.5 }, { key: 'postWithLink', credits: 20 }] } }),
]

beforeEach(() => {
    forgetHub()
    jest.clearAllMocks()
    jest.mocked(setAddOnEvents).mockResolvedValue(undefined)
    jest.mocked(fetchAddOns).mockImplementation(async (_caller, part) => (part === 'hub' ? HUB : [addOn('meetings', { machine: 'off', everyCoworker: true })]))
})

describe('the add-ons of the settings', () => {
    it('says what each one is at, and opens its page, or where it is connected', async () => {
        await render(<AddOnsScreen />)
        expect(await screen.findByLabelText('LinkedIn Pro, 1 signed out')).toBeTruthy()
        expect(screen.getByLabelText('Email, 1 coworker, Included')).toBeTruthy()
        expect(await screen.findByLabelText('Meetings, The machine is not answering')).toBeTruthy()
        await fireEvent.press(screen.getByLabelText('Slack, 1 coworker'))
        expect(router.push).toHaveBeenLastCalledWith({ pathname: '/settings/add-ons/[slug]', params: { slug: 'slack' } })
        await fireEvent.press(screen.getByLabelText('Telegram, A Telegram bot for each coworker'))
        expect(router.push).toHaveBeenLastCalledWith({ pathname: '/paid-app', params: { app: 'telegram', icon: '/services/telegram.svg' } })
        await fireEvent.press(screen.getByLabelText('X, Post on X, Credits per use'))
        expect(router.push).toHaveBeenLastCalledWith({ pathname: '/settings/add-ons/[slug]', params: { slug: 'x' } })
    })

    it('lists those of the catalog on a hub that does not know them', async () => {
        jest.mocked(fetchAddOns).mockRejectedValue(new Error('Not found'))
        await render(<AddOnsScreen />)
        expect(await screen.findByLabelText('LinkedIn Pro, Prospect from LinkedIn')).toBeTruthy()
        expect(addOnsOf(CATALOG).map(connector => connector.slug)).toEqual(['linkedin-pro', 'slack-pro', 'x'])
    })
})

describe('one add-on', () => {
    it('says what each action on X costs, before an account is connected', async () => {
        await render(<AddOnScreen slug="x" />)
        expect(await screen.findByText('Post with a link')).toBeTruthy()
        expect(screen.getByText('1.5 credits')).toBeTruthy()
        expect(screen.getByText('20 credits')).toBeTruthy()
    })

    it('switches one event of a coworker, sent with the ones it keeps, then reads what the hub made of it', async () => {
        const slack = HUB.find(addOn => addOn.slug === 'slack')!
        jest.mocked(setAddOnEvents).mockImplementation(async (_caller, _slug, _id, { events }) => {
            jest.mocked(fetchAddOns).mockResolvedValue(HUB.map(addOn => (addOn === slack ? { ...slack, coworkers: [{ ...slack.coworkers[0], name: 'Nora B.', events }] } : addOn)))
        })
        await render(<AddOnScreen slug="slack" />)
        await fireEvent(await screen.findByTestId('wake-nora-mention'), 'valueChange', true)
        await waitFor(() => expect(setAddOnEvents).toHaveBeenCalledWith(mockCaller, 'slack', 'nora', { accountId: 's', events: ['dm', 'mention'] }))
        expect(isSwitchOn(screen.getByTestId('wake-nora-mention'))).toBe(true)
        expect(await screen.findByText('Nora B.')).toBeTruthy()
        expect(isSwitchOn(screen.getByTestId('wake-nora-mention'))).toBe(true)
    })

    it('shows those of the catalog on a hub that does not know the page', async () => {
        jest.mocked(fetchAddOns).mockRejectedValue(new Error('Not found'))
        await render(<AddOnScreen slug="slack" />)
        expect(await screen.findByLabelText('LinkedIn Pro, Prospect from LinkedIn')).toBeTruthy()
    })

    it('takes a change back when the hub refuses it', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
        jest.mocked(setAddOnEvents).mockRejectedValue(new Error('Your role does not allow this'))
        await render(<AddOnScreen slug="slack" />)
        await fireEvent(await screen.findByTestId('wake-nora-dm'), 'valueChange', false)
        await waitFor(() => expect(alert).toHaveBeenCalledWith('Could not save', 'Your role does not allow this'))
        await waitFor(() => expect(isSwitchOn(screen.getByTestId('wake-nora-dm'))).toBe(true))
    })

    it('keeps one switch beside each address on a hub that does not send the levels, greyed for a coworker the caller may not change, and opens what a mail may do', async () => {
        await render(<AddOnScreen slug="email" />)
        expect(await screen.findByText('nora@rerun.email')).toBeTruthy()
        expect(isSwitchDisabled(screen.getByTestId('wake-nora'))).toBe(false)
        expect(isSwitchDisabled(screen.getByTestId('wake-scout'))).toBe(true)
        await act(async () => fireEvent.press(screen.getByLabelText('Nora')))
        expect(router.push).toHaveBeenLastCalledWith({ pathname: '/coworker/[id]/email', params: { id: 'nora' } })
    })
})
