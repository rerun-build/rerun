import type { PaidAppView, StoreBilling } from '@rerun/contracts'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native'
import { router } from 'expo-router'
import { Alert } from 'react-native'

import { checkPaidAppSignIn, lendPaidAppAccount, linkWhatsapp, readPaidApp, signInToLinkedin } from '@/api/paid-apps'
import { showActionSheet } from '@/components/ui/system-dialogs'
import { NOT_SOLD, SELLING } from '@/store/__fixtures__/store-billing'

import { PaidAppScreen } from './PaidAppScreen'

// Runs the screen's focus effect again, as when the store's sheet closes over it.
let mockFocus: () => void = () => {}
jest.mock('expo-router', () => ({
    router: { back: jest.fn(), push: jest.fn(), setParams: jest.fn() },
    useFocusEffect: (effect: () => void) => {
        mockFocus = effect
        jest.requireActual('react').useEffect(effect, [effect])
    },
}))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('expo-image', () => ({ Image: () => null }))
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }))
jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn() }))
jest.mock('expo-localization', () => ({ getLocales: () => [{ regionCode: 'FR', languageTag: 'fr-FR' }] }))
jest.mock('@/lib/haptics', () => ({ notificationAsync: jest.fn(), NotificationFeedbackType: { Success: 'success' } }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 't' }, me: { workspace: { id: 7 } } }), useCan: () => mockCanBuy }))
jest.mock('@/components/connectors/door-actions', () => ({ useDoorCoworker: (id: string | null) => (id ? { id, kind: 'coworker', name: 'Scout', status: 'idle' } : null) }))
jest.mock('@/components/ui/system-dialogs', () => ({ showActionSheet: jest.fn() }))
let mockStoreBilling: StoreBilling | null = null
let mockStoreFailed = false
let mockCanBuy = true
jest.mock('@/store/useStoreBilling', () => ({ useStoreBilling: () => ({ billing: mockStoreBilling, failed: mockStoreFailed, reload: jest.fn() }) }))
jest.mock('@/data/useWorkspaceAgents', () => ({
    useWorkspaceAgents: () => [
        { id: 'a1', name: 'Scout', disabledAt: null },
        { id: 'a2', name: 'Léa', disabledAt: null },
    ],
}))
jest.mock('@/api/paid-apps', () => ({
    paidAppRefusalOf: () => null,
    readPaidApp: jest.fn(),
    signInToLinkedin: jest.fn(),
    linkWhatsapp: jest.fn(),
    checkPaidAppSignIn: jest.fn(),
    cancelPaidAppSignIn: jest.fn().mockResolvedValue(undefined),
    lendPaidAppAccount: jest.fn().mockResolvedValue(undefined),
    takeBackPaidAppAccount: jest.fn().mockResolvedValue(undefined),
}))

const CALLER = { accessToken: 't', workspaceId: 7 }

const view = (over: Partial<PaidAppView> = {}): PaidAppView => ({ app: 'linkedin', name: 'LinkedIn Pro', subscribed: true, managed: false, paused: false, allowance: 'free_slot', trialEndsAt: null, canConnect: true, connections: [], slack: null, ...over })

// Hermes has none of them: the screens must read without them, as on a phone (RER-992).
const HERMES_MISSING = ['RelativeTimeFormat', 'ListFormat', 'DisplayNames', 'Segmenter'] as const
const saved = Object.fromEntries(HERMES_MISSING.map(name => [name, (Intl as Record<string, unknown>)[name]]))

describe('a paid app on the phone', () => {
    beforeAll(() => HERMES_MISSING.forEach(name => delete (Intl as Record<string, unknown>)[name]))
    afterAll(() => Object.assign(Intl, saved))
    beforeEach(() => {
        jest.clearAllMocks()
        mockStoreBilling = SELLING
        mockStoreFailed = false
        mockCanBuy = true
    })

    it('sends a workspace whose accounts are all taken to the store, on the next level', async () => {
        jest.mocked(readPaidApp).mockResolvedValue(view({ allowance: 'buy_slot', connections: [{ id: 'c1', label: 'Ada Lovelace', status: 'connected', agents: [] }] }))
        await render(<PaidAppScreen app="linkedin" agentId="a1" icon={null} onClose={jest.fn()} />)
        await fireEvent.press(await screen.findByLabelText('Add an account'))
        expect(router.push).toHaveBeenCalledWith({ pathname: '/purchase', params: { kind: 'slot', app: 'linkedin' } })
    })

    // RER-1811: the store's sheet would wait for prices the hub never offers.
    it('says to add the account on the web when the store does not sell it', async () => {
        mockStoreBilling = NOT_SOLD
        jest.mocked(readPaidApp).mockResolvedValue(view({ allowance: 'buy_slot' }))
        await render(<PaidAppScreen app="linkedin" agentId="a1" icon={null} onClose={jest.fn()} />)
        expect(await screen.findByText('Add an account on rerun.build')).toBeTruthy()
        expect(screen.queryByLabelText('Add an account')).toBeNull()
        expect(router.push).not.toHaveBeenCalled()
    })

    it('offers nothing to buy until the store says what it sells, and the web once its answer failed', async () => {
        mockStoreBilling = null
        jest.mocked(readPaidApp).mockResolvedValue(view({ allowance: 'buy_slot', connections: [{ id: 'c1', label: 'Ada Lovelace', status: 'connected', agents: [] }] }))
        await render(<PaidAppScreen app="linkedin" agentId="a1" icon={null} onClose={jest.fn()} />)
        expect(await screen.findByText('Ada Lovelace')).toBeTruthy()
        expect(screen.queryByLabelText('Add an account')).toBeNull()
        expect(screen.queryByText('Add an account on rerun.build')).toBeNull()

        mockStoreFailed = true
        await render(<PaidAppScreen app="linkedin" agentId="a1" icon={null} onClose={jest.fn()} />)
        expect(await screen.findByText('Add an account on rerun.build')).toBeTruthy()
    })

    it('offers to connect the account just bought, with nothing to buy twice while it reads again', async () => {
        let answer: (read: PaidAppView) => void = () => {}
        jest.mocked(readPaidApp).mockResolvedValueOnce(view({ allowance: 'buy_slot' })).mockReturnValueOnce(new Promise(resolve => (answer = resolve)))
        await render(<PaidAppScreen app="linkedin" agentId="a1" icon={null} onClose={jest.fn()} />)
        await fireEvent.press(await screen.findByLabelText('Add an account'))
        expect(router.push).toHaveBeenCalledTimes(1)

        await act(async () => mockFocus())
        await fireEvent.press(screen.getByLabelText('Add an account'))
        expect(router.push).toHaveBeenCalledTimes(1)

        await act(async () => answer(view({ allowance: 'free_slot' })))
        expect(await screen.findByLabelText('Connect an account')).toBeTruthy()
        expect(screen.queryByLabelText('Add an account')).toBeNull()
    })

    it('offers to read again, never to buy again, when the accounts could not be read after a purchase', async () => {
        jest.mocked(readPaidApp).mockResolvedValueOnce(view({ allowance: 'buy_slot' })).mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(view({ allowance: 'free_slot' }))
        await render(<PaidAppScreen app="linkedin" agentId="a1" icon={null} onClose={jest.fn()} />)
        await screen.findByLabelText('Add an account')
        await act(async () => mockFocus())
        expect(await screen.findByText('Offline')).toBeTruthy()
        expect(screen.queryByLabelText('Add an account')).toBeNull()
        await fireEvent.press(screen.getByLabelText('Retry'))
        expect(await screen.findByLabelText('Connect an account')).toBeTruthy()
    })

    it('tells whoever connects accounts without paying for them to ask an admin', async () => {
        mockCanBuy = false
        jest.mocked(readPaidApp).mockResolvedValue(view({ allowance: 'buy_slot' }))
        await render(<PaidAppScreen app="linkedin" agentId="a1" icon={null} onClose={jest.fn()} />)
        expect(await screen.findByText('Ask an admin to add an account')).toBeTruthy()
        expect(screen.queryByLabelText('Add an account')).toBeNull()
        expect(screen.queryByText('Add an account on rerun.build')).toBeNull()
    })

    it("signs in to LinkedIn, types the code it sent, and lends the account to the coworker", async () => {
        jest.mocked(readPaidApp).mockResolvedValue(view({ allowance: 'subscriber_trial' }))
        jest.mocked(signInToLinkedin).mockResolvedValue({ status: 'checkpoint', connectionId: 'c1', checkpointType: 'email', sentTo: 'a***@rerun.build', link: null })
        jest.mocked(checkPaidAppSignIn).mockResolvedValue({ status: 'connected', connectionId: 'c1', label: 'Ada Lovelace', trialEndsAt: null })
        await render(<PaidAppScreen app="linkedin" agentId="a1" icon={null} onClose={jest.fn()} />)

        await screen.findByText('Free for 5 days')
        await fireEvent.press(screen.getByLabelText('Connect an account'))
        await fireEvent.changeText(screen.getByLabelText('Email'), 'ada@rerun.build')
        await fireEvent.changeText(screen.getByLabelText('Password'), 'secret')
        await fireEvent.press(screen.getByLabelText('Sign in'))
        expect(signInToLinkedin).toHaveBeenCalledWith(CALLER, { email: 'ada@rerun.build', password: 'secret', country: 'FR' })

        await fireEvent.changeText(await screen.findByLabelText('Code'), '123456')
        await fireEvent.press(screen.getByLabelText('Verify'))
        await screen.findByText('Ada Lovelace connected')
        expect(checkPaidAppSignIn).toHaveBeenCalledWith(CALLER, 'linkedin', 'c1', '123456')
        expect(lendPaidAppAccount).toHaveBeenCalledWith(CALLER, 'linkedin', 'a1', 'c1')
    })

    it('asks before slots set to end are billed again, and connects once it is agreed to', async () => {
        const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})
        jest.mocked(readPaidApp).mockResolvedValue(view({ resumes: { slots: 2, endsAt: '2027-01-03T12:00:00Z' } }))
        await render(<PaidAppScreen app="linkedin" agentId={null} icon={null} onClose={jest.fn()} />)

        await fireEvent.press(await screen.findByLabelText('Connect an account'))
        expect(alert).toHaveBeenCalledWith('Keep your 2 slots?', 'They no longer end on January 3: billed again from then on, on rerun.build.', expect.any(Array))
        expect(screen.queryByLabelText('Email')).toBeNull()

        const buttons = alert.mock.calls[0][2] ?? []
        expect(buttons.map(button => button.text)).toEqual(['Cancel', 'Keep and connect'])
        await act(async () => buttons[1].onPress?.())
        expect(await screen.findByLabelText('Email')).toBeTruthy()
        alert.mockRestore()
    })

    it('links a WhatsApp number with the pairing code it shows', async () => {
        jest.mocked(readPaidApp).mockResolvedValue(view({ app: 'whatsapp', name: 'WhatsApp Pro' }))
        jest.mocked(linkWhatsapp).mockResolvedValue({ status: 'checkpoint', connectionId: 'c2', checkpointType: 'code', sentTo: null, link: { pairingCode: 'ABCD-1234', expiresInSeconds: 180 } })
        await render(<PaidAppScreen app="whatsapp" agentId={null} icon={null} onClose={jest.fn()} />)

        await fireEvent.press(await screen.findByLabelText('Connect an account'))
        await fireEvent.changeText(screen.getByLabelText('Phone number'), '06 12 34 56 78')
        await fireEvent.press(screen.getByLabelText('Get a code'))
        expect(linkWhatsapp).toHaveBeenCalledWith(CALLER, '+33612345678', undefined)
        expect(await screen.findByText('ABCD-1234')).toBeTruthy()
    })

    it("lends an account of the workspace to the coworker when it is ticked", async () => {
        jest.mocked(readPaidApp).mockResolvedValue(view({ allowance: 'buy_slot', connections: [{ id: 'c1', label: 'Ada Lovelace', status: 'connected', agents: [] }] }))
        await render(<PaidAppScreen app="linkedin" agentId="a1" icon={null} onClose={jest.fn()} />)
        await fireEvent.press(await screen.findByLabelText('Ada Lovelace'))
        await waitFor(() => expect(lendPaidAppAccount).toHaveBeenCalledWith(CALLER, 'linkedin', 'a1', 'c1'))
    })

    it('picks a coworker without a bot from the Vault, then asks for its token at once', async () => {
        jest.mocked(readPaidApp).mockResolvedValue(view({ app: 'telegram', name: 'Telegram', connections: [{ id: 'c1', label: '@scout_bot', status: 'connected', agents: [{ id: 'a1', name: 'Scout' }] }] }))
        jest.mocked(showActionSheet).mockImplementation((_request, onSelect) => onSelect(0))
        await render(<PaidAppScreen app="telegram" agentId={null} icon={null} onClose={jest.fn()} />)
        await fireEvent.press(await screen.findByLabelText('Give a coworker a bot'))
        expect(jest.mocked(showActionSheet).mock.calls[0][0].options).toEqual(['Léa', 'Cancel'])
        expect(router.setParams).toHaveBeenCalledWith({ agent: 'a2' })
        expect(await screen.findByLabelText('Bot token')).toBeTruthy()
    })
})
