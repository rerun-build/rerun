import { fireEvent, render, screen } from '@testing-library/react-native'

import { BOX_MANAGE_REASON, OPEN_LOCK, type ManageLock } from '@/auth/access'
import type { ShownModel } from '@/data/useAgentModels'
import type { AgentView } from '@rerun/contracts'

import { CoworkerDetails } from './CoworkerDetails'

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: () => true } }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-svg', () => {
    const Shape = () => null
    return { __esModule: true, default: Shape, Svg: Shape, Path: Shape, G: Shape, Circle: Shape, Rect: Shape, Defs: Shape, LinearGradient: Shape, RadialGradient: Shape, Stop: Shape, Polygon: Shape, Ellipse: Shape, Line: Shape, ClipPath: Shape, Mask: Shape }
})

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(async () => true) }))

// The ellipsis menu is native (SwiftUI, Jetpack Compose); the rows under test are not.
jest.mock('@/components/ui/NativeMenu', () => ({ NativeMenu: () => null, MenuItem: () => null, CircleTrigger: () => null }))

const noop = () => {}

function renderDetails(model: ShownModel, onModel = noop, lock: ManageLock = OPEN_LOCK, lastError: AgentView['lastError'] = null, onOpenConversation: (id: string) => void = noop, onClearError?: () => void) {
    return render(<CoworkerDetails coworker={{ id: 'agent-scout', name: 'Scout', status: lastError ? 'error' : 'idle', boxName: 'Sales' }} model={model} models={null} lastError={lastError} onOpenConversation={onOpenConversation} onClearError={onClearError} files={null} apps={null} routines={null} notifications={null} computerUnavailable={null} canDelete lock={lock} deleteLock={lock} appsLock={lock} onBack={noop} onModel={onModel} onLook={noop} onChat={noop} onAddApp={noop} onRename={noop} onDelete={noop} onFiles={noop} onApps={noop} onRoutines={noop} onComputer={noop} onNotifications={noop} />)
}

describe('the Model row of the coworker details', () => {
    it('names the model the coworker runs and opens the sheet', async () => {
        const onModel = jest.fn()
        await renderDetails({ id: 'claude-opus-5-5', label: 'Claude Opus 5.5', provider: 'claude' }, onModel)
        expect(screen.getByText('Claude Opus 5.5')).toBeTruthy()
        await fireEvent.press(screen.getByTestId('row-model'))
        expect(onModel).toHaveBeenCalledTimes(1)
    })

    it('stays open on a coworker the caller only uses: the sheet shows it read only', async () => {
        const onModel = jest.fn()
        await renderDetails({ id: 'rerun-max', label: 'Default · Rerun Max', provider: 'rerun' }, onModel, { locked: true, reason: BOX_MANAGE_REASON })
        expect(screen.getByText('Default · Rerun Max')).toBeTruthy()
        await fireEvent.press(screen.getByTestId('row-model'))
        expect(onModel).toHaveBeenCalledTimes(1)
    })

    it('sits above Files', async () => {
        await renderDetails(null)
        const labels = screen.getAllByText(/^(Model|Files)$/).map(node => node.props.children)
        expect(labels).toEqual(['Model', 'Files'])
    })

    it('leaves out the backups while its models are not read, rather than loading for ever', async () => {
        await renderDetails(undefined)
        expect(screen.queryByTestId('row-backups')).toBeNull()
    })
})

describe('a coworker in error', () => {
    it('says why on its details, and opens the conversation that failed', async () => {
        const onOpenConversation = jest.fn()
        await renderDetails(null, noop, OPEN_LOCK, { message: 'Claude: 500 Internal server error', conversationId: 'conv-failed' }, onOpenConversation)
        await fireEvent.press(screen.getByText('Open conversation'))
        expect(onOpenConversation).toHaveBeenCalledWith('conv-failed')
    })

    it('offers a new model when its plan is used up', async () => {
        const onModel = jest.fn()
        await renderDetails(null, onModel, OPEN_LOCK, { message: "You've hit your weekly limit", conversationId: 'conv-failed' })
        await fireEvent.press(screen.getByText('Switch model'))
        expect(onModel).toHaveBeenCalledTimes(1)
    })

    it('puts its error mark away, whatever the error offers besides', async () => {
        const onClearError = jest.fn()
        await renderDetails(null, noop, OPEN_LOCK, { message: 'Hit 5-hour usage limit, retried 3 times', conversationId: 'conv-failed' }, noop, onClearError)
        await fireEvent.press(screen.getByText('Clear the error'))
        expect(onClearError).toHaveBeenCalledTimes(1)
    })

    it('shows nothing when it is not in error', async () => {
        await renderDetails(null, noop, OPEN_LOCK, null, noop, jest.fn())
        expect(screen.queryByText('Open conversation')).toBeNull()
        expect(screen.queryByText('Switch model')).toBeNull()
        expect(screen.queryByText('Clear the error')).toBeNull()
    })
})

describe('the actions under the name of the coworker', () => {
    async function renderHero(lock: ManageLock = OPEN_LOCK) {
        const calls = { onChat: jest.fn(), onAddApp: jest.fn(), onRename: jest.fn() }
        await render(<CoworkerDetails coworker={{ id: 'agent-scout', name: 'Scout', status: 'idle', boxName: 'Sales' }} model={null} models={null} lastError={null} onOpenConversation={noop} files={null} apps={null} routines={null} notifications={null} computerUnavailable={null} canDelete lock={lock} deleteLock={lock} appsLock={lock} onBack={noop} onModel={noop} onLook={noop} onDelete={noop} onFiles={noop} onApps={noop} onRoutines={noop} onComputer={noop} onNotifications={noop} {...calls} />)
        return calls
    }

    it('opens the chat, the catalog and the rename in one touch, and has no Edit button', async () => {
        const calls = await renderHero()
        expect(screen.queryByText('Edit')).toBeNull()
        await fireEvent.press(screen.getByRole('button', { name: 'Chat with Scout' }))
        await fireEvent.press(screen.getByRole('button', { name: 'Add app' }))
        await fireEvent.press(screen.getByRole('button', { name: 'Scout' }))
        expect(calls.onChat).toHaveBeenCalledTimes(1)
        expect(calls.onAddApp).toHaveBeenCalledTimes(1)
        expect(calls.onRename).toHaveBeenCalledTimes(1)
    })

    it('keeps the chat open to a caller who only uses the coworker, not the rename nor Add app', async () => {
        const calls = await renderHero({ locked: true, reason: BOX_MANAGE_REASON })
        expect(screen.queryByRole('button', { name: 'Scout' })).toBeNull()
        expect(screen.getByRole('button', { name: 'Add app' }).props.accessibilityState).toMatchObject({ disabled: true })
        await fireEvent.press(screen.getByRole('button', { name: 'Chat with Scout' }))
        expect(calls.onChat).toHaveBeenCalledTimes(1)
    })
})

describe('the coworker’s email address', () => {
    it('shows under its name and copies with a tap', async () => {
        const Clipboard = jest.requireMock('expo-clipboard') as { setStringAsync: jest.Mock }
        await render(<CoworkerDetails coworker={{ id: 'agent-scout', name: 'Scout', status: 'idle', boxName: 'Sales', email: 'scout.k7f2@rerun.email' }} model={null} models={null} lastError={null} onOpenConversation={noop} files={null} apps={null} routines={null} notifications={null} computerUnavailable={null} canDelete lock={OPEN_LOCK} deleteLock={OPEN_LOCK} appsLock={OPEN_LOCK} onBack={noop} onModel={noop} onLook={noop} onChat={noop} onAddApp={noop} onRename={noop} onDelete={noop} onFiles={noop} onApps={noop} onRoutines={noop} onComputer={noop} onNotifications={noop} />)
        expect(screen.getByText('scout.k7f2@rerun.email')).toBeTruthy()
        await fireEvent.press(screen.getByTestId('coworker-email'))
        expect(Clipboard.setStringAsync).toHaveBeenCalledWith('scout.k7f2@rerun.email')
        expect(screen.getByLabelText('Address copied')).toBeTruthy()
    })

    it('shows nothing while the address is not read, or when there is none', async () => {
        await renderDetails(null)
        expect(screen.queryByTestId('coworker-email')).toBeNull()
    })
})
