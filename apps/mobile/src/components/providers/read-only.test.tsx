import { fireEvent, render, screen } from '@testing-library/react-native'

import { ROLE_REASON } from '@/auth/access'
import { isSwitchDisabled } from '@/test/switch'

import { AI_CONNECTIONS_FULL, AI_CONNECTIONS_RERUN_ONLY } from './__fixtures__/ai-connections'
import { ConnectionDetail } from './ConnectionDetail'
import { ProvidersList } from './ProvidersList'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: () => true } }))
jest.mock('@/data/useBrand', () => ({ useBrandName: () => 'Rerun', useUnderBrand: () => false }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ me: null }) }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }))

const ROLE_TEXT = "Your role doesn't allow this"

const listHandlers = () => ({ onClose: jest.fn(), onOpen: jest.fn(), onAdd: jest.fn(), onAddKind: jest.fn(), onChangeDefault: jest.fn() })

describe('AI providers for a member', () => {
    it('opens every source to read and greys the default and every add', async () => {
        const handlers = listHandlers()
        await render(<ProvidersList view={AI_CONNECTIONS_FULL} readOnlyReason={ROLE_REASON} {...handlers} />)
        expect(screen.getByText(ROLE_TEXT)).toBeTruthy()
        await fireEvent.press(screen.getByTestId('provider-default'))
        expect(handlers.onChangeDefault).not.toHaveBeenCalled()
        await fireEvent.press(screen.getByTestId('add-row-key'))
        expect(handlers.onAddKind).not.toHaveBeenCalled()
        await fireEvent.press(screen.getByTestId('provider-cnx-openrouter'))
        expect(handlers.onOpen).toHaveBeenCalledWith('cnx-openrouter')
    })

    it('greys the providers an empty group offers to add', async () => {
        const handlers = listHandlers()
        await render(<ProvidersList view={AI_CONNECTIONS_RERUN_ONLY} readOnlyReason={ROLE_REASON} {...handlers} />)
        await fireEvent.press(screen.getByTestId('add-claude'))
        expect(handlers.onAdd).not.toHaveBeenCalled()
    })

    it('keeps everything open to an admin', async () => {
        const handlers = listHandlers()
        await render(<ProvidersList view={AI_CONNECTIONS_FULL} {...handlers} />)
        expect(screen.queryByText(ROLE_TEXT)).toBeNull()
        await fireEvent.press(screen.getByTestId('add-row-key'))
        expect(handlers.onAddKind).toHaveBeenCalledWith('key')
    })

    it('shows a connection without letting it be renamed, switched or removed', async () => {
        const connection = AI_CONNECTIONS_FULL.connections.find(candidate => candidate.id === 'cnx-openrouter')!
        const onRemove = jest.fn()
        const onRename = jest.fn()
        await render(<ConnectionDetail connection={connection} view={AI_CONNECTIONS_FULL} error={null} onBack={() => {}} onRename={onRename} onModels={() => {}} onBaseUrl={async () => {}} onExtraModels={() => {}} onRetry={async () => {}} onSignInAgain={() => {}} replacement={{ key: '', onKey: () => {}, busy: false, error: null, onSave: () => {} }} onRemove={onRemove} readOnlyReason={ROLE_REASON} />)
        expect(screen.getByText(ROLE_TEXT)).toBeTruthy()
        await fireEvent.press(screen.getByText(`Remove ${connection.name}`))
        expect(onRemove).not.toHaveBeenCalled()
        await fireEvent.press(screen.getByLabelText('Name'))
        expect(onRename).not.toHaveBeenCalled()
        for (const model of connection.models) {
            const toggle = screen.queryByTestId(`model-${model.id}`)
            if (toggle) expect(isSwitchDisabled(toggle)).toBe(true)
        }
    })
})
