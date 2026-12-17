import { PERMISSION_KEYS, type AgentModels, type PermissionKey } from '@rerun/contracts'
import { act, fireEvent, render, screen, within } from '@testing-library/react-native'
import { router } from 'expo-router'
import type { ReactElement, ReactNode } from 'react'
import { Text } from 'react-native'

import type { CoworkerAccess } from '@/auth/access'
import { useModelConfirmation } from '@/data/model-confirmation'

import { AgentModelSheet } from './AgentModelSheet'

const mocks = { fetchAgentModels: jest.fn(), setAgentModel: jest.fn(), setModelPin: jest.fn(), access: { access: 'manage', known: true } as CoworkerAccess, permissions: new Set<PermissionKey>(PERMISSION_KEYS) }

jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() }, useFocusEffect: (effect: () => void) => jest.requireActual('react').useEffect(effect, [effect]) }))
jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default)
jest.mock('react-native-svg', () => ({ __esModule: true, default: () => null, Path: () => null }))
jest.mock('@/api/models', () => ({ fetchAgentModels: (...args: unknown[]) => mocks.fetchAgentModels(...args), setAgentModel: (...args: unknown[]) => mocks.setAgentModel(...args), setModelPin: (...args: unknown[]) => mocks.setModelPin(...args) }))
jest.mock('@/auth/AuthProvider', () => ({ useAuth: () => ({ session: { access_token: 'token' }, me: { workspace: { id: 7, role: 'admin' } } }), useWorkspacePermissions: () => mocks.permissions }))
jest.mock('@/data/useCoworkerAccess', () => ({ useCoworkerAccess: () => mocks.access }))
jest.mock('@/components/ui/NativeMenu', () => {
    const { Pressable, Text, View } = jest.requireActual('react-native')
    const Section = ({ title, children }: { title?: string; children?: ReactNode }) => (
        <>
            {title ? <Text>{title}</Text> : null}
            {children}
        </>
    )
    // The rows of a menu sit under `<trigger id>-items`, so a test reaches the menu of one row.
    const Menu = ({ trigger, children }: { trigger: ReactElement<{ testID?: string }>; children?: ReactNode }) => (
        <>
            {trigger}
            <View testID={`${trigger.props.testID}-items`}>{children}</View>
        </>
    )
    const Item = ({ label, onPress }: { label: string; onPress: () => void }) => (
        <Pressable onPress={onPress}>
            <Text>{label}</Text>
        </Pressable>
    )
    const Toggle = ({ label, isOn, onChange }: { label: string; isOn: boolean; onChange: () => void }) => (
        <Pressable onPress={onChange} accessibilityState={{ checked: isOn }}>
            <Text>{label}</Text>
        </Pressable>
    )
    return { NativeMenu: Menu, MenuToggle: Toggle, MenuSection: Section, MenuItem: Item }
})

const CLAUDE = 'cnx-claude'
const models = (pinned: AgentModels['pinned'], pinnedToTop?: AgentModels['pinnedToTop']): AgentModels => ({
    groups: [
        { connectionId: 'rerun', label: 'Rerun', provider: 'rerun', defaultModel: 'rerun-smart', models: [{ id: 'rerun-smart', label: 'Rerun' }] },
        {
            connectionId: CLAUDE,
            label: 'Claude',
            provider: 'claude',
            defaultModel: 'claude-opus-5-5',
            models: [
                { id: 'claude-opus-5-5', label: 'Opus 5.5' },
                { id: 'claude-haiku-4-5', label: 'Haiku 4.5' },
            ],
        },
    ],
    pinned,
    resolved: pinned,
    boxDefault: { connectionId: CLAUDE, model: 'claude-opus-5-5' },
    pinnedToTop,
})

const open = async (pinned: AgentModels['pinned'], pinnedToTop?: AgentModels['pinnedToTop']) => {
    mocks.fetchAgentModels.mockResolvedValue(models(pinned, pinnedToTop))
    await render(<AgentModelSheet agentId="scout" />)
    await act(async () => {})
}

describe('the reasoning effort of the model sheet', () => {
    beforeEach(() => {
        mocks.fetchAgentModels.mockReset()
        mocks.setAgentModel.mockReset().mockResolvedValue(undefined)
        mocks.access = { access: 'manage', known: true }
        mocks.permissions = new Set(PERMISSION_KEYS)
    })

    it('offers it on a model that takes one, never on Haiku 4.5 nor on Rerun', async () => {
        await open(null)
        expect(within(screen.getByTestId(`model-menu-${CLAUDE}-claude-opus-5-5-items`)).getByText('Reasoning')).toBeTruthy()
        expect(within(screen.getByTestId(`model-menu-${CLAUDE}-claude-haiku-4-5-items`)).queryByText('Reasoning')).toBeNull()
        expect(within(screen.getByTestId('model-menu-rerun-rerun-smart-items')).queryByText('Reasoning')).toBeNull()
    })

    it('pins the model with the level picked for it', async () => {
        await open(null)
        await fireEvent.press(screen.getAllByText('High')[0])
        expect(mocks.setAgentModel).toHaveBeenCalledWith({ accessToken: 'token', workspaceId: 7 }, 'scout', { connectionId: CLAUDE, model: 'claude-opus-5-5', effort: 'high' })
    })

    it("lists the model's native levels, up to Max on Opus 5.5", async () => {
        await open(null)
        expect(screen.getAllByText(/^(Default|Low|Medium|High|Extra high|Max|Ultra)$/).map(node => node.props.children)).toEqual(['Default', 'Low', 'Medium', 'High', 'Extra high', 'Max'])
        await fireEvent.press(screen.getByText('Max'))
        expect(mocks.setAgentModel.mock.lastCall?.[2]).toEqual({ connectionId: CLAUDE, model: 'claude-opus-5-5', effort: 'max' })
    })

    it('shows the level pinned on its row, and ticks it in the menu', async () => {
        await open({ connectionId: CLAUDE, model: 'claude-opus-5-5', effort: 'high' })
        expect(screen.getByTestId(`model-${CLAUDE}-claude-opus-5-5`)).toHaveTextContent(/High/)
        expect(screen.getAllByText('High')[1].parent?.props.accessibilityState).toEqual({ checked: true })
    })

    it('keeps a tap on the row free of any level, so the engine decides as before', async () => {
        await open(null)
        await fireEvent.press(screen.getByTestId(`model-${CLAUDE}-claude-opus-5-5`))
        expect(mocks.setAgentModel.mock.lastCall?.[2]).toEqual({ connectionId: CLAUDE, model: 'claude-opus-5-5' })
    })

    it('sends no level for Default on a row that has none, and clears the one it has', async () => {
        await open(null)
        await fireEvent.press(screen.getAllByText('Default')[0])
        expect(mocks.setAgentModel.mock.lastCall?.[2]).toEqual({ connectionId: CLAUDE, model: 'claude-opus-5-5' })
        mocks.setAgentModel.mockClear()
        await open({ connectionId: CLAUDE, model: 'claude-opus-5-5', effort: 'high' })
        await fireEvent.press(screen.getAllByText('Default')[0])
        expect(mocks.setAgentModel.mock.lastCall?.[2]).toEqual({ connectionId: CLAUDE, model: 'claude-opus-5-5', effort: null })
    })

    it('reaches the setting beside the row, not inside its button', async () => {
        await open(null)
        const row = screen.getByTestId(`model-${CLAUDE}-claude-opus-5-5`)
        expect(within(row).queryByTestId(`model-menu-${CLAUDE}-claude-opus-5-5`)).toBeNull()
    })

    it('leaves no level to someone who only uses the coworker', async () => {
        mocks.access = { access: 'use', known: true }
        await open(null)
        expect(screen.queryByText('Reasoning')).toBeNull()
        expect(screen.queryByText('High')).toBeNull()
    })

    it('leaves no level to a role that does not edit coworkers, and says why', async () => {
        mocks.permissions = new Set(['coworkers.use'])
        await open(null)
        expect(screen.queryByText('Reasoning')).toBeNull()
        expect(screen.getAllByText("Your role doesn't allow this").length).toBeGreaterThan(0)
    })
})

// RER-624: a saved pick tells the chat it goes back to, which says "Default for" the coworker; a refused
// one keeps the sheet open on its notice.
describe('the model sheet once a model is picked', () => {
    beforeEach(() => {
        mocks.fetchAgentModels.mockReset()
        mocks.setAgentModel.mockReset().mockResolvedValue(undefined)
        mocks.access = { access: 'manage', known: true }
        mocks.permissions = new Set(PERMISSION_KEYS)
        jest.mocked(router.back).mockClear()
    })

    it('closes and has the chat confirm once the hub saved it', async () => {
        function Chat() {
            return <Text testID="chat">{String(useModelConfirmation('scout', 'Default for Scout').shown)}</Text>
        }
        mocks.fetchAgentModels.mockResolvedValue(models(null))
        // One tree: a second render would take the chat off screen.
        await render(
            <>
                <Chat />
                <AgentModelSheet agentId="scout" />
            </>
        )
        await act(async () => {})
        await fireEvent.press(screen.getByTestId(`model-${CLAUDE}-claude-opus-5-5`))
        await act(async () => {})
        expect(router.back).toHaveBeenCalledTimes(1)
        expect(screen.getByTestId('chat').props.children).toBe('true')
    })

    it('stays open on its notice when the hub refuses it', async () => {
        mocks.setAgentModel.mockRejectedValue(new Error('403'))
        await open(null)
        await fireEvent.press(screen.getByTestId(`model-${CLAUDE}-claude-opus-5-5`))
        await act(async () => {})
        expect(router.back).not.toHaveBeenCalled()
        expect(screen.getByText(/not answering/)).toBeTruthy()
    })
})

// RER-763: the models a person pins sit in a section of their own at the top, whatever their provider,
// and are saved on the hub so the web reads the same list.
describe('the pinned models of the model sheet', () => {
    const OPUS = { connectionId: CLAUDE, model: 'claude-opus-5-5' }
    const HAIKU = { connectionId: CLAUDE, model: 'claude-haiku-4-5' }
    const pinIn = (testID: string, label: string) => fireEvent.press(within(screen.getByTestId(`${testID}-items`)).getByText(label))

    beforeEach(() => {
        mocks.fetchAgentModels.mockReset()
        mocks.setAgentModel.mockReset().mockResolvedValue(undefined)
        mocks.setModelPin.mockReset()
        mocks.access = { access: 'manage', known: true }
        mocks.permissions = new Set(PERMISSION_KEYS)
    })

    it('shows no section while nothing is pinned', async () => {
        await open(null)
        expect(screen.queryByText('Pinned')).toBeNull()
    })

    it('lifts a pinned model out of its group, and skips a pin whose connection is gone', async () => {
        await open(null, [{ connectionId: 'cnx-gone', model: 'gpt-5' }, HAIKU])
        expect(screen.getByText('Pinned')).toBeTruthy()
        expect(screen.getByTestId(`model-pinned-${CLAUDE}-claude-haiku-4-5`)).toBeTruthy()
        expect(screen.queryByTestId(`model-${CLAUDE}-claude-haiku-4-5`)).toBeNull()
        expect(screen.getByTestId(`model-${CLAUDE}-claude-opus-5-5`)).toBeTruthy()
    })

    it('pins a model from its menu, at once, without touching the coworker', async () => {
        mocks.setModelPin.mockResolvedValue([OPUS])
        await open(null)
        await pinIn(`model-menu-${CLAUDE}-claude-opus-5-5`, 'Pin to top')
        await act(async () => {})
        expect(mocks.setModelPin).toHaveBeenCalledWith({ accessToken: 'token', workspaceId: 7 }, { ...OPUS, pinned: true })
        expect(screen.getByTestId(`model-pinned-${CLAUDE}-claude-opus-5-5`)).toBeTruthy()
        expect(mocks.setAgentModel).not.toHaveBeenCalled()
    })

    it('unpins it and puts it back in its group', async () => {
        mocks.setModelPin.mockResolvedValue([])
        await open(null, [OPUS])
        await pinIn(`model-menu-pinned-${CLAUDE}-claude-opus-5-5`, 'Unpin')
        await act(async () => {})
        expect(mocks.setModelPin).toHaveBeenCalledWith({ accessToken: 'token', workspaceId: 7 }, { ...OPUS, pinned: false })
        expect(screen.queryByText('Pinned')).toBeNull()
        expect(screen.getByTestId(`model-${CLAUDE}-claude-opus-5-5`)).toBeTruthy()
    })

    it('lets someone who only uses the coworker pin for themselves', async () => {
        mocks.access = { access: 'use', known: true }
        mocks.setModelPin.mockResolvedValue([HAIKU])
        await open(null)
        await pinIn(`model-menu-${CLAUDE}-claude-haiku-4-5`, 'Pin to top')
        await act(async () => {})
        expect(mocks.setModelPin).toHaveBeenCalled()
    })

    it('puts the list back and says why the hub refused the pin, until the next one goes through', async () => {
        mocks.setModelPin.mockRejectedValueOnce(new Error('You can pin up to 20 models. Unpin one first.')).mockResolvedValueOnce([HAIKU])
        await open(null)
        await pinIn(`model-menu-${CLAUDE}-claude-opus-5-5`, 'Pin to top')
        await act(async () => {})
        expect(screen.queryByText('Pinned')).toBeNull()
        expect(screen.getByText('You can pin up to 20 models. Unpin one first.')).toBeTruthy()
        expect(screen.queryByText(/not answering/)).toBeNull()
        await pinIn(`model-menu-${CLAUDE}-claude-haiku-4-5`, 'Pin to top')
        await act(async () => {})
        expect(screen.queryByText('You can pin up to 20 models. Unpin one first.')).toBeNull()
    })

    it('keeps Unpin alone on a pinned model the workspace may no longer pick', async () => {
        const RERUN = { connectionId: 'rerun', model: 'rerun-smart' }
        const locked = models(null, [RERUN])
        mocks.fetchAgentModels.mockResolvedValue({ ...locked, groups: locked.groups.map(group => (group.connectionId === 'rerun' ? { ...group, models: group.models.map(model => ({ ...model, locked: true })) } : group)) })
        mocks.setModelPin.mockResolvedValue([])
        await render(<AgentModelSheet agentId="scout" />)
        await act(async () => {})
        expect(within(screen.getByTestId('model-menu-pinned-rerun-rerun-smart-items')).queryByText('Pin to top')).toBeNull()
        await pinIn('model-menu-pinned-rerun-rerun-smart', 'Unpin')
        await act(async () => {})
        expect(mocks.setModelPin).toHaveBeenCalledWith({ accessToken: 'token', workspaceId: 7 }, { ...RERUN, pinned: false })
        expect(screen.queryByTestId('model-menu-rerun-rerun-smart')).toBeNull()
    })
})

// RER-1101: a ChatGPT plan and an OpenAI key serve the same models, and the fallback was the key with no
// credit left while every route picked the plan.
describe('Smart routing in the model sheet', () => {
    beforeEach(() => {
        mocks.fetchAgentModels.mockReset()
        mocks.access = { access: 'manage', known: true }
        mocks.permissions = new Set(PERMISSION_KEYS)
    })

    it('names the model and the connection it falls back to', async () => {
        const astra = { id: 'gpt-6-astra', label: 'GPT-6 Astra' }
        const openaiAstra = { connectionId: 'cnx-openai', model: 'gpt-6-astra' }
        mocks.fetchAgentModels.mockResolvedValue({
            groups: [
                { connectionId: 'cnx-chatgpt', label: 'ChatGPT', provider: 'codex', defaultModel: 'gpt-6-astra', models: [astra] },
                { connectionId: 'cnx-openai', label: 'OpenAI', provider: 'openai', defaultModel: 'gpt-6-astra', models: [astra] },
            ],
            pinned: openaiAstra,
            resolved: openaiAstra,
            boxDefault: { connectionId: 'cnx-chatgpt', model: 'gpt-6-astra' },
            smartRouting: { on: true, available: true },
        } satisfies AgentModels)
        await render(<AgentModelSheet agentId="foreman" />)
        await act(async () => {})
        expect(screen.getByText('Falls back to GPT-6 Astra on OpenAI')).toBeTruthy()
    })

    it.each([
        ['rerun-max', 'Falls back to Rerun'],
        ['rerun-smart', 'Falls back to Rerun Smart'],
    ])('names a Rerun fallback (%s) without the connection, which the model already carries', async (model, line) => {
        const rerun = { connectionId: 'rerun', model }
        mocks.fetchAgentModels.mockResolvedValue({
            groups: [{ connectionId: 'rerun', label: 'Rerun', provider: 'rerun', defaultModel: 'rerun-max', models: [{ id: 'rerun-max', label: 'Rerun' }, { id: 'rerun-smart', label: 'Smart' }] }],
            pinned: rerun,
            resolved: rerun,
            boxDefault: { connectionId: 'rerun', model: 'rerun-max' },
            smartRouting: { on: true, available: true },
        } satisfies AgentModels)
        await render(<AgentModelSheet agentId="foreman" />)
        await act(async () => {})
        expect(screen.getByText(line)).toBeTruthy()
        expect(screen.queryByText(/ on Rerun/)).toBeNull()
    })
})
