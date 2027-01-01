import { FOREMAN_AGENT_ID, type AddonSummary, type TeamsSetup as Setup } from '@rerun/contracts'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import * as WebBrowser from 'expo-web-browser'
import { Alert, Share } from 'react-native'

import { fetchAddOns } from '@/api/addons'
import { addCoworkerToTeams, disconnectPaidAppAccount, disconnectTeams, readTeamsSetup } from '@/api/paid-apps'
import { forgetHub } from '@/data/hub-store'
import { isSwitchDisabled, isSwitchOn } from '@/test/switch'

import { AddOnScreen } from './AddOnScreen'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() }, useNavigation: () => ({ getState: () => ({ index: 1 }) }), useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]) }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn().mockResolvedValue({ type: 'dismiss' }) }))
const mockCaller = { accessToken: 'token', workspaceId: 7 }
jest.mock('@/auth/useCaller', () => ({ useCaller: () => mockCaller }))
let mockMayConnect = true
jest.mock('@/auth/AuthProvider', () => ({ useCan: () => mockMayConnect }))
jest.mock('@/api/addons', () => ({ fetchAddOns: jest.fn(), setAddOnEvents: jest.fn(), setAddOnCoworker: jest.fn() }))
jest.mock('@/api/paid-apps', () => ({ readTeamsSetup: jest.fn(), addCoworkerToTeams: jest.fn(), disconnectPaidAppAccount: jest.fn(), disconnectTeams: jest.fn() }))
jest.mock('@/components/settings/email/useCoworkerDomain', () => ({ useCoworkerDomain: () => null }))
jest.mock('@/components/connectors/useConnectors', () => ({ useConnectors: () => ({ connectors: [] }) }))

const setup = (over: Partial<Setup> = {}): Setup => ({ status: 'connected', organization: 'Acme', adminLink: 'https://app.test/teams-connect?invite=x', signInUrl: 'https://app.test/start?invite=x', ...over })
const nora = { id: 'nora', name: 'Nora', locked: false }
const without: AddonSummary = { slug: 'teams', connected: false, machine: null, accounts: [], everyCoworker: false, coworkers: [], team: [nora], receivesMail: null, cost: { kind: 'free', rates: [] } }
const withNora: AddonSummary = { ...without, connected: true, accounts: [{ id: 'bot', name: 'Nora', status: 'connected' }], coworkers: [{ ...nora, accountId: 'bot', detail: null, events: ['dm', 'mention', 'thread'], unreached: false }] }

beforeEach(() => {
    forgetHub()
    jest.clearAllMocks()
    mockMayConnect = true
    jest.mocked(readTeamsSetup).mockResolvedValue(setup())
    jest.mocked(fetchAddOns).mockResolvedValue([without])
})

describe('Teams on the phone', () => {
    it('opens Microsoft in the browser, then follows on once the organization is connected', async () => {
        jest.mocked(readTeamsSetup).mockResolvedValueOnce(setup({ status: 'new', organization: null }))
        await render(<AddOnScreen slug="teams" />)
        const signIn = await screen.findByTestId('teams-sign-in')
        expect(isSwitchDisabled(screen.getByTestId('teams-nora'))).toBe(true)
        await fireEvent.press(signIn)
        expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith('https://app.test/start?invite=x')
        expect(await screen.findByText('Acme')).toBeTruthy()
        expect(isSwitchDisabled(screen.getByTestId('teams-nora'))).toBe(false)
    })

    it('waits for the admin once the link left, and no more when the sheet is dismissed', async () => {
        jest.mocked(readTeamsSetup).mockResolvedValue(setup({ status: 'new', organization: null }))
        const share = jest.spyOn(Share, 'share').mockResolvedValueOnce({ action: Share.dismissedAction, activityType: undefined }).mockResolvedValueOnce({ action: Share.sharedAction, activityType: undefined })
        await render(<AddOnScreen slug="teams" />)
        await fireEvent.press(await screen.findByTestId('teams-admin-link'))
        await waitFor(() => expect(share).toHaveBeenCalledTimes(1))
        expect(await screen.findByText('A Teams admin signs in once.')).toBeTruthy()
        await fireEvent.press(screen.getByTestId('teams-admin-link'))
        expect(await screen.findByText('Waiting for your admin')).toBeTruthy()
    })

    it('waits for the admin even when the phone never says how the share ended', async () => {
        jest.mocked(readTeamsSetup).mockResolvedValue(setup({ status: 'new', organization: null }))
        jest.spyOn(Share, 'share').mockReturnValueOnce(new Promise(() => {}))
        await render(<AddOnScreen slug="teams" />)
        await fireEvent.press(await screen.findByTestId('teams-admin-link'))
        expect(await screen.findByText('Waiting for your admin')).toBeTruthy()
    })

    it('puts a coworker in Teams, with what wakes it', async () => {
        jest.mocked(addCoworkerToTeams).mockImplementation(async () => void jest.mocked(fetchAddOns).mockResolvedValue([withNora]))
        await render(<AddOnScreen slug="teams" />)
        await fireEvent(await screen.findByTestId('teams-nora'), 'valueChange', true)
        expect(addCoworkerToTeams).toHaveBeenCalledWith(mockCaller, 'nora')
        expect(isSwitchOn(await screen.findByTestId('wake-nora-thread'))).toBe(true)
        expect(screen.getByText('In Teams')).toBeTruthy()
    })

    it('takes the switch back and says why when Microsoft refuses', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
        jest.mocked(addCoworkerToTeams).mockRejectedValue(new Error('Your organization blocks custom apps'))
        await render(<AddOnScreen slug="teams" />)
        await fireEvent(await screen.findByTestId('teams-nora'), 'valueChange', true)
        await waitFor(() => expect(alert).toHaveBeenCalledWith('Could not add Nora', 'Your organization blocks custom apps'))
        await waitFor(() => expect(isSwitchOn(screen.getByTestId('teams-nora'))).toBe(false))
    })

    it('asks before a coworker leaves Teams for everyone', async () => {
        jest.mocked(fetchAddOns).mockResolvedValue([withNora])
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
        await render(<AddOnScreen slug="teams" />)
        await fireEvent(await screen.findByTestId('teams-nora'), 'valueChange', false)
        expect(disconnectPaidAppAccount).not.toHaveBeenCalled()
        const remove = alert.mock.calls[0][2]!.find(button => button.style === 'destructive')!
        await act(async () => remove.onPress!())
        expect(disconnectPaidAppAccount).toHaveBeenCalledWith(mockCaller, 'teams', 'bot')
    })

    it('disconnects the organization once confirmed, and offers the sign-in again', async () => {
        jest.mocked(fetchAddOns).mockResolvedValue([withNora])
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
        jest.mocked(disconnectTeams).mockImplementation(async () => {
            jest.mocked(readTeamsSetup).mockResolvedValue(setup({ status: 'new', organization: null }))
            jest.mocked(fetchAddOns).mockResolvedValue([without])
        })
        await render(<AddOnScreen slug="teams" />)
        await fireEvent.press(await screen.findByTestId('teams-disconnect'))
        expect(disconnectTeams).not.toHaveBeenCalled()
        expect(alert.mock.calls[0].slice(0, 2)).toEqual(['Disconnect Acme?', '1 coworker leaves Teams for everyone, right away.'])
        const confirm = alert.mock.calls[0][2]!.find(button => button.style === 'destructive')!
        await act(async () => confirm.onPress!())
        expect(disconnectTeams).toHaveBeenCalledWith(mockCaller)
        expect(await screen.findByTestId('teams-sign-in')).toBeTruthy()
        expect(screen.queryByTestId('teams-disconnect')).toBeNull()
    })

    it('stays connected and says why when it could not be disconnected', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
        jest.mocked(disconnectTeams).mockRejectedValue(new Error('Try later'))
        await render(<AddOnScreen slug="teams" />)
        await fireEvent.press(await screen.findByTestId('teams-disconnect'))
        expect(alert.mock.calls[0][1]).toBeUndefined()
        await act(async () => alert.mock.calls[0][2]!.find(button => button.style === 'destructive')!.onPress!())
        expect(alert).toHaveBeenCalledWith('Could not disconnect Acme', 'Try later')
        expect(screen.getByText('Acme')).toBeTruthy()
    })

    it('shows who is in Teams, and nothing to connect, to someone who may not', async () => {
        mockMayConnect = false
        jest.mocked(fetchAddOns).mockResolvedValue([withNora])
        await render(<AddOnScreen slug="teams" />)
        expect(isSwitchDisabled(await screen.findByTestId('teams-nora'))).toBe(true)
        expect(readTeamsSetup).not.toHaveBeenCalled()
        expect(screen.getByText("Your role doesn't allow this")).toBeTruthy()
    })

    it('leaves the Chief of Staff out, which does not join Teams', async () => {
        const chief = { id: FOREMAN_AGENT_ID, name: 'Chief of Staff', locked: false }
        jest.mocked(fetchAddOns).mockResolvedValue([{ ...without, team: [chief, nora] }])
        const { unmount } = await render(<AddOnScreen slug="teams" />)
        expect(await screen.findByTestId('teams-nora')).toBeTruthy()
        expect(screen.queryByTestId(`teams-${FOREMAN_AGENT_ID}`)).toBeNull()
        await unmount()

        forgetHub()
        jest.mocked(fetchAddOns).mockResolvedValue([{ ...without, team: [chief] }])
        await render(<AddOnScreen slug="teams" />)
        expect(await screen.findByText('Acme')).toBeTruthy()
        expect(screen.queryByText('Coworkers')).toBeNull()
    })

    it('says so when Microsoft 365 could not be read, and tries again', async () => {
        jest.mocked(readTeamsSetup).mockRejectedValueOnce(new Error('timeout'))
        await render(<AddOnScreen slug="teams" />)
        await fireEvent.press(await screen.findByText('Retry'))
        expect(await screen.findByText('Acme')).toBeTruthy()
    })
})
