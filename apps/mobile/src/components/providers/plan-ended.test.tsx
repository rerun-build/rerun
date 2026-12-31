import type { AiConnectionView } from '@rerun/contracts'
import { fireEvent, render, screen } from '@testing-library/react-native'
import * as WebBrowser from 'expo-web-browser'

import { ROLE_REASON, type AccessReason } from '@/auth/access'

import { AI_CONNECTIONS_FULL } from './__fixtures__/ai-connections'
import { ConnectionDetail } from './ConnectionDetail'
import { ProvidersList } from './ProvidersList'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: () => true } }))
jest.mock('expo-web-browser', () => ({ openBrowserAsync: jest.fn() }))
jest.mock('@/data/useBrand', () => ({ useBrandName: () => 'Rerun', useUnderBrand: () => false }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ me: null }) }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }))

const BILLING_URL = 'https://claude.ai/settings/billing'
const PLAN_ENDED = /This Claude account has no active plan/
const REJECTED = /This sign-in was rejected/

const turnedAway = (patch: Partial<AiConnectionView>): AiConnectionView => ({ ...AI_CONNECTIONS_FULL.connections.find(connection => connection.id === 'cnx-claude')!, status: 'reconnect', ...patch })
const ended = turnedAway({ planEnded: true })
const rejected = turnedAway({})

const viewWith = (claude: AiConnectionView) => ({ ...AI_CONNECTIONS_FULL, connections: AI_CONNECTIONS_FULL.connections.map(connection => (connection.id === claude.id ? claude : connection)), default: { connectionId: claude.id, model: 'claude-opus-5-5', label: 'Opus 5.5' } })

async function renderList(claude: AiConnectionView, readOnlyReason?: AccessReason) {
    const onOpen = jest.fn()
    await render(<ProvidersList view={viewWith(claude)} onClose={jest.fn()} onOpen={onOpen} onAdd={jest.fn()} onAddKind={jest.fn()} onChangeDefault={jest.fn()} readOnlyReason={readOnlyReason} />)
    return onOpen
}

async function renderDetail(claude: AiConnectionView, readOnlyReason?: AccessReason) {
    const onSignInAgain = jest.fn()
    await render(<ConnectionDetail connection={claude} view={viewWith(claude)} error={null} onBack={jest.fn()} onRename={jest.fn()} onModels={jest.fn()} onBaseUrl={async () => {}} onExtraModels={jest.fn()} onRetry={async () => {}} onSignInAgain={onSignInAgain} replacement={{ key: '', onKey: jest.fn(), busy: false, error: null, onSave: jest.fn() }} onRemove={jest.fn()} readOnlyReason={readOnlyReason} />)
    return onSignInAgain
}

beforeEach(() => jest.mocked(WebBrowser.openBrowserAsync).mockClear())

describe('a Claude plan that ended', () => {
    it('is renewed at Claude from the default model, never signed in again', async () => {
        const onOpen = await renderList(ended)
        expect(screen.getByText('No active plan')).toBeTruthy()
        expect(screen.queryByText('Sign in again')).toBeNull()
        await fireEvent.press(screen.getByText('Renew on claude.ai'))
        expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(BILLING_URL)
        expect(onOpen).not.toHaveBeenCalled()
    })

    it('is explained on its page, which also takes another account', async () => {
        const onSignInAgain = await renderDetail(ended)
        expect(screen.getByText('No active plan')).toBeTruthy()
        expect(screen.getByText(PLAN_ENDED)).toBeTruthy()
        expect(screen.queryByText(REJECTED)).toBeNull()
        expect(screen.queryByText('Sign in again')).toBeNull()
        await fireEvent.press(screen.getByText('Renew on claude.ai'))
        expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(BILLING_URL)
        expect(onSignInAgain).not.toHaveBeenCalled()
        await fireEvent.press(screen.getByText('Sign in with another account'))
        expect(onSignInAgain).toHaveBeenCalledTimes(1)
    })

    it('leaves a member the link to Claude, not the sign-in', async () => {
        const onSignInAgain = await renderDetail(ended, ROLE_REASON)
        await fireEvent.press(screen.getByText('Sign in with another account'))
        expect(onSignInAgain).not.toHaveBeenCalled()
        await fireEvent.press(screen.getByText('Renew on claude.ai'))
        expect(WebBrowser.openBrowserAsync).toHaveBeenCalledWith(BILLING_URL)
    })
})

describe('a rejected Claude sign-in', () => {
    it('is still signed in again from the default model', async () => {
        const onOpen = await renderList(rejected)
        const [button, badge] = screen.getAllByText('Sign in again')
        expect(badge).toBeTruthy()
        await fireEvent.press(button)
        expect(onOpen).toHaveBeenCalledWith('cnx-claude')
        expect(screen.queryByText('Renew on claude.ai')).toBeNull()
    })

    it('is still signed in again from its page', async () => {
        const onSignInAgain = await renderDetail(rejected)
        expect(screen.getByText(REJECTED)).toBeTruthy()
        expect(screen.queryByText(PLAN_ENDED)).toBeNull()
        expect(screen.queryByText('Renew on claude.ai')).toBeNull()
        await fireEvent.press(screen.getAllByText('Sign in again')[1])
        expect(onSignInAgain).toHaveBeenCalledTimes(1)
    })
})
