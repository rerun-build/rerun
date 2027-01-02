// @vitest-environment happy-dom
import { act, createElement, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { AgentSettingsProps } from '@/components/agent/settings/types'
import { trackConfigSave } from '@/lib/agents/pending-config-saves'
import type { IsoAgent } from '@/lib/board/types'
import { READ_LIMIT_MS } from '@/lib/reads/time-limit'
import { answerBootParts } from '@/test/boot-fetch'
import { answerHub, BLOCKED } from '@/test/hub-fetch'
import type { ModelRoute } from '@rerun/contracts'

// The panel reads a coworker's soul from its engine, which can answer late. Moved to another coworker
// in the meantime, it used to fill its form with the first one's soul, and Save wrote it onto the second.

const reads = vi.hoisted(() => ({
    getAgentDetailAction: vi.fn(),
    listAgentVariablesAction: vi.fn(),
    loadMemberInstructionsAction: vi.fn(),
    getAgentRoutesSupportAction: vi.fn(),
    getAgentBackupsSupportAction: vi.fn(),
    listAgentSharesAction: vi.fn(),
}))

const mocks = vi.hoisted(() => ({
    readDetail: vi.fn(),
    readInstructions: vi.fn(async (): Promise<{ instructions: string | null } | null> => null),
    updateAgentConfigAction: vi.fn(async () => ({ success: true })),
    saveMemberInstructionsAction: vi.fn(async (text: string) => ({ ok: true, instructions: text })),
    updateAgentRoutesAction: vi.fn(async () => ({ success: true })),
    renameForemanAction: vi.fn(),
    foremanName: null as string | null,
    can: true,
    rows: null as AgentSettingsProps | null,
    bar: null as { dirty: boolean; onSave: () => void } | null,
}))

vi.unmock('@/lib/boot/read-boot-part')
vi.mock('@/app/api/_actions/agent.actions', () => ({
    ...reads,
    activateAgentAction: vi.fn(),
    deactivateAgentAction: vi.fn(),
    updateAgentConfigAction: mocks.updateAgentConfigAction,
    updateAgentKeysAction: vi.fn(),
}))
vi.mock('@/app/api/_actions/member-instructions.actions', () => ({ ...reads, saveMemberInstructionsAction: mocks.saveMemberInstructionsAction }))
vi.mock('@/app/api/_actions/foreman-name.actions', () => ({ renameForemanAction: mocks.renameForemanAction }))
vi.mock('@/app/api/_actions/agent-routes.actions', () => ({ ...reads, updateAgentRoutesAction: mocks.updateAgentRoutesAction }))
vi.mock('@/app/api/_actions/agent-backups.actions', () => ({ ...reads, updateAgentBackupsAction: vi.fn() }))
vi.mock('@/app/api/_actions/agent-share.actions', () => ({ ...reads, revokeAgentShareAction: vi.fn() }))
vi.mock('next-intl', () => {
    const translate = (key: string) => key
    return { useTranslations: () => translate }
})
vi.mock('@/hooks/useErrorText', async importOriginal => ({ ...(await importOriginal<object>()), useErrorText: () => () => 'error' }))
vi.mock('@/hooks/useBoxAccess', () => ({ useCanOnAgent: () => mocks.can, useCan: () => mocks.can, useAgentAccess: () => 'manage' }))
vi.mock('@/hooks/useCan', () => ({ useRoleCan: () => mocks.can }))
vi.mock('@/hooks/useBoxManageReason', () => ({ useAgentPermissionReason: () => 'not allowed' }))
vi.mock('@/hooks/useEntitlements', () => ({ useEntitlements: () => ({ noFreeAgentSlot: false }) }))
vi.mock('@/hooks/useRerunCredit', () => ({ useRerunCredit: () => null }))
vi.mock('@/hooks/useNotificationPrefs', () => ({ useNotificationPrefs: () => ({ ruleOf: () => ({ mode: 'default' }) }) }))
vi.mock('@/hooks/useWorkspaceConnections', () => {
    const refresh = vi.fn(async () => {})
    return { useWorkspaceConnections: () => ({ connections: [], boxDefault: null, backups: { backups: [], rerunCreditLastResort: false }, routes: { enabled: true, routes: [] }, spaceRoutes: {}, loading: false, refresh }) }
})
vi.mock('@/lib/engine/ai-sources', () => ({ coworkerMain: () => ({ connectionId: 'rerun', model: 'model' }) }))
vi.mock('@/components/workspace/workspace-features', () => ({ useWorkspaceFeatures: () => ({ modelPicker: true, aiProviders: true, shareLinks: true }) }))
vi.mock('@/stores/board.store', () => ({ useBoardStore: (select: (state: Record<string, unknown>) => unknown) => select({ renameAgent: vi.fn(), _localActivateAgent: vi.fn(), _localDeactivateAgent: vi.fn(), agents: [], spaces: [], spaceGrants: [] }) }))
vi.mock('@/stores/notifications.store', () => ({ useNotificationsStore: (select: (state: Record<string, unknown>) => unknown) => select({ openNotifications: vi.fn() }) }))
vi.mock('@/stores/workspace-settings.store', () => ({ useWorkspaceSettingsStore: (select: (state: Record<string, unknown>) => unknown) => select({ openAiProviders: vi.fn() }) }))
vi.mock('@/stores/foreman.store', () => ({ useForemanStore: { getState: () => ({ name: mocks.foremanName, setName: (name: string | null) => void (mocks.foremanName = name) }) } }))
vi.mock('@/components/dialogs/DeleteAgentDialog', () => ({ DeleteAgentDialog: () => null }))
vi.mock('@/components/dialogs/BoxAccessDialog', () => ({ BoxAccessDialog: () => null }))
vi.mock('@/components/connections/routes/BoxRoutesDialog', () => ({ SpaceRoutesDialog: () => null }))
vi.mock('@/components/ui/read-error', () => ({ ReadError: () => null }))
vi.mock('@rerun/ui/forms', () => ({
    UnsavedChangesBar: (props: NonNullable<typeof mocks.bar>) => {
        mocks.bar = props
        return null
    },
}))
vi.mock('@/components/agent/settings/AgentSettingsRows', () => ({
    AgentSettingsRows: (props: AgentSettingsProps) => {
        mocks.rows = props
        return createElement('div', null, props.instructions?.value, props.bar)
    },
}))

const { AgentPanelSettings } = await import('./AgentPanelSettings')

const coworker = (id: string, over: Partial<IsoAgent> = {}): IsoAgent => ({ id, name: id, handle: null, description: null, templateId: null, status: 'idle', position: { col: 0, row: 0 }, workspaceId: 7, spaceId: 'box', disabledAt: null, disabledReason: null, ...over })
const detail = (soul: string) => ({ soul, config: { verbosity: 'normal', routes: null, backups: null } })
const route = (id: string): ModelRoute => ({ id, name: id, description: id, examples: [], pick: { connectionId: 'rerun', model: 'model' }, effort: null, template: null })

function deferred<T>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>(done => (resolve = done))
    return { promise, resolve }
}

let container: HTMLDivElement
let root: Root
let asked: string[][]

const settingsOf = (key: string): unknown => {
    const [part, id = ''] = key.split(':')
    const answers: Record<string, () => unknown> = {
        agentDetail: () => mocks.readDetail(id),
        memberInstructions: () => mocks.readInstructions(),
        agentVariables: () => [],
        agentRoutesSupport: () => true,
        agentBackupsSupport: () => true,
        agentShares: () => ({ ok: true, shares: [] }),
    }
    return answers[part]?.()
}

// Past the few milliseconds the reads are gathered for.
const settle = () => act(async () => void (await new Promise(resolve => setTimeout(resolve, 60))))
const show = async (agent: IsoAgent) => {
    await act(async () => root.render(createElement(AgentPanelSettings, { agent })))
    await settle()
}
const close = () => act(async () => root.render(null))
const saveInstructions = async (text: string) => {
    let refused: string | null | undefined
    await act(async () => void (refused = await mocks.rows?.instructions?.onSave(text)))
    return refused
}

beforeEach(() => {
    vi.clearAllMocks()
    mocks.can = true
    mocks.foremanName = 'Nova'
    mocks.rows = null
    mocks.bar = null
    mocks.readDetail.mockImplementation(async (id: string) => detail(`soul of ${id}`))
    asked = answerBootParts(settingsOf)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.restoreAllMocks()
})

describe('AgentPanelSettings', () => {
    it('never fills the form of a coworker with the soul of the one before', async () => {
        const late = deferred<ReturnType<typeof detail>>()
        mocks.readDetail.mockImplementation(async (id: string) => (id === 'first' ? late.promise : detail('soul of second')))

        await show(coworker('first'))
        await show(coworker('second'))
        await act(async () => late.resolve(detail('soul of first')))
        await settle()

        expect(container.textContent).toBe('soul of second')
    })

    const readAgain = () => act(async () => (mocks.rows?.notice as ReactElement<{ onRetry: () => void }>).props.onRetry())

    it('says the configuration could not be read, and reads it again on Try again', async () => {
        mocks.readDetail.mockResolvedValueOnce(null)
        await show(coworker('ada'))
        expect(mocks.rows?.notice).toBeDefined()
        expect(mocks.rows?.instructions).toBeUndefined()

        await readAgain()
        await settle()
        expect(container.textContent).toBe('soul of ada')
        expect(mocks.rows?.notice).toBeUndefined()
    })

    it('stops waiting for a hub that never answers, and reads again on Try again', async () => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
        try {
            let blocked = true
            answerHub((part, id) => (blocked ? BLOCKED : settingsOf(id === undefined ? part : `${part}:${String(id)}`)))
            const pass = (ms: number) =>
                act(async () => {
                    await vi.advanceTimersByTimeAsync(ms)
                    for (let tick = 0; tick < 10; tick++) await new Promise(resolve => setImmediate(resolve))
                })
            await act(async () => root.render(createElement(AgentPanelSettings, { agent: coworker('ada') })))
            await pass(1_000)
            expect(mocks.rows).toBeNull()

            await pass(READ_LIMIT_MS)
            expect(mocks.rows).not.toBeNull()
            expect((mocks.rows as AgentSettingsProps | null)?.notice).toBeDefined()

            blocked = false
            await readAgain()
            await pass(1_000)
            expect(container.textContent).toBe('soul of ada')
            expect(mocks.rows?.backups).toMatchObject({ own: null })
            expect(mocks.rows?.routes).toMatchObject({ own: null })
            expect(mocks.rows?.variables?.variables).toEqual([])
        } finally {
            vi.useRealTimers()
        }
    })

    it('saves the reply length alone with the bar, never the instructions nor the model', async () => {
        await show(coworker('ada'))
        expect(mocks.bar?.dirty).toBe(false)

        await act(async () => mocks.rows?.verbosity?.onChange('concise'))
        expect(mocks.bar?.dirty).toBe(true)
        await act(async () => mocks.bar?.onSave())

        expect(mocks.updateAgentConfigAction).toHaveBeenCalledExactlyOnceWith('ada', { verbosity: 'concise' })
        expect(mocks.bar?.dirty).toBe(false)
    })

    it('saves the instructions as the editor does, without the reply length still being chosen', async () => {
        await show(coworker('ada'))
        await act(async () => mocks.rows?.verbosity?.onChange('concise'))

        expect(await saveInstructions('new soul')).toBeNull()
        expect(mocks.updateAgentConfigAction).toHaveBeenCalledExactlyOnceWith('ada', { soul: 'new soul' })
        expect(mocks.rows?.instructions?.value).toBe('new soul')
        expect(mocks.rows?.verbosity?.value).toBe('concise')
        expect(mocks.bar?.dirty).toBe(true)
    })

    it.each([
        ['are refused', async () => ({ success: false })],
        ['never reach the hub', async () => Promise.reject(new Error('offline'))],
    ])('answers an error and keeps the saved instructions when the new ones %s', async (_, answer) => {
        mocks.updateAgentConfigAction.mockImplementationOnce(answer)
        await show(coworker('ada'))

        expect(await saveInstructions('new soul')).toBe('error')
        expect(mocks.rows?.instructions?.value).toBe('soul of ada')
    })

    it('lets a member who cannot manage the Chief of Staff save their own instructions, and nothing else', async () => {
        mocks.can = false
        mocks.readInstructions.mockResolvedValueOnce({ instructions: 'short answers' })
        await show(coworker('chief', { kind: 'foreman' }))
        expect(mocks.rows?.instructions).toMatchObject({ kind: 'own', value: 'short answers' })
        expect(mocks.rows?.instructions?.readOnlyReason).toBeUndefined()
        expect(mocks.rows?.remove).toBeUndefined()
        expect(mocks.rows?.active).toBeUndefined()

        expect(await saveInstructions('long answers')).toBeNull()

        expect(mocks.saveMemberInstructionsAction).toHaveBeenCalledExactlyOnceWith('long answers')
        expect(mocks.updateAgentConfigAction).not.toHaveBeenCalled()
        expect(mocks.rows?.instructions?.value).toBe('long answers')
        expect(mocks.bar?.dirty).toBe(false)
    })

    it('offers nothing to save while the engine does not answer', async () => {
        mocks.readDetail.mockResolvedValue(null)
        await show(coworker('ada'))

        expect(mocks.rows?.notice).toBeDefined()
        expect(mocks.rows?.instructions).toBeUndefined()
        expect(mocks.rows?.verbosity).toBeUndefined()
        expect(mocks.rows?.routes).toBeUndefined()
        expect(mocks.rows?.backups).toBeUndefined()
    })

    it('reads nothing of a switched-off coworker, and reads it anew once switched back on', async () => {
        const off = { disabledAt: '2026-12-29T00:00:00Z', disabledReason: 'manual' }
        await show(coworker('ada'))
        await show(coworker('ada', off))
        expect(mocks.readDetail).toHaveBeenCalledTimes(1)
        expect(mocks.rows?.instructions).toBeUndefined()

        mocks.readDetail.mockResolvedValue(detail('soul saved since'))
        await show(coworker('ada'))
        expect(mocks.rows?.instructions?.value).toBe('soul saved since')
    })

    it('shows the new name of the Chief of Staff before the hub answers, then the one it kept', async () => {
        const answer = deferred<{ ok: true; name: string }>()
        mocks.renameForemanAction.mockReturnValueOnce(answer.promise)
        await show(coworker('chief', { kind: 'foreman' }))

        await act(async () => mocks.rows?.onRename('Max  Power'))
        expect(mocks.foremanName).toBe('Max  Power')
        await act(async () => answer.resolve({ ok: true, name: 'Max Power' }))
        expect(mocks.foremanName).toBe('Max Power')
    })

    it.each([
        ['is refused', async () => ({ ok: false, error: 'no' })],
        ['never reaches the hub', async () => Promise.reject(new Error('offline'))],
    ])('gives the Chief of Staff its name back when the new one %s', async (_, answer) => {
        mocks.renameForemanAction.mockImplementationOnce(answer)
        await show(coworker('chief', { kind: 'foreman' }))

        await act(async () => mocks.rows?.onRename('Max'))
        expect(mocks.foremanName).toBe('Nova')
    })

    it('sends the routes still being typed when the panel closes', async () => {
        await show(coworker('ada'))
        const routes = mocks.rows?.routes
        if (!routes || routes === 'loading') throw new Error('the routes were not read')

        await act(async () => routes.onChange([route('quick')]))
        expect(mocks.updateAgentRoutesAction).not.toHaveBeenCalled()
        await close()

        expect(mocks.updateAgentRoutesAction).toHaveBeenCalledExactlyOnceWith('ada', [route('quick')])
    })

    // Next runs the server actions of a tab one after the other: five of them took as long as the five
    // together, up to 17 s at the top of the hour (RER-1888).
    it('reads all it shows of a coworker in one GET, without a server action', async () => {
        await show(coworker('first'))

        expect(asked.map(parts => parts.toSorted())).toEqual([['agentBackupsSupport:first', 'agentDetail:first', 'agentRoutesSupport:first', 'agentShares', 'agentVariables:first']])
        for (const read of Object.values(reads)) expect(read).not.toHaveBeenCalled()
        expect(mocks.rows?.routes).toMatchObject({ own: null })
        expect(mocks.rows?.backups).toMatchObject({ own: null })
        expect(mocks.rows?.variables?.variables).toEqual([])
        expect(mocks.rows?.links?.shares).toEqual([])
    })

    it("reads the person's own instructions with the rest for the Chief of Staff", async () => {
        mocks.readInstructions.mockResolvedValueOnce({ instructions: 'Be brief' })
        await show(coworker('foreman', { kind: 'foreman' }))

        expect(asked).toHaveLength(1)
        expect(asked[0]).toContain('memberInstructions')
        expect(mocks.rows?.instructions?.value).toBe('Be brief')
    })

    it('reads a coworker only once its last save has landed', async () => {
        const save = deferred<void>()
        void trackConfigSave('first', save.promise)
        await show(coworker('first'))
        expect(asked.flat()).not.toContain('agentDetail:first')

        await act(async () => save.resolve())
        await settle()
        expect(asked.flat()).toContain('agentDetail:first')
    })

    it('reads a coworker opened again only once the instructions it saved have landed', async () => {
        const written = deferred<{ success: boolean }>()
        mocks.updateAgentConfigAction.mockReturnValueOnce(written.promise)
        await show(coworker('first'))
        await act(async () => void mocks.rows?.instructions?.onSave('a new soul'))
        await close()

        asked.length = 0
        await show(coworker('first'))
        expect(mocks.updateAgentConfigAction).toHaveBeenCalledWith('first', { soul: 'a new soul' })
        expect(asked.flat()).not.toContain('agentDetail:first')

        await act(async () => written.resolve({ success: true }))
        await settle()
        expect(asked.flat()).toContain('agentDetail:first')
    })

    it('reads a coworker opened again only once the routes sent as it closed have landed', async () => {
        const written = deferred<{ success: boolean }>()
        mocks.updateAgentRoutesAction.mockReturnValueOnce(written.promise)
        await show(coworker('first'))
        const routes = mocks.rows?.routes
        if (!routes || routes === 'loading') throw new Error('the routes were not read')
        await act(async () => routes.onChange([route('quick')]))
        await close()

        asked.length = 0
        await show(coworker('first'))
        expect(asked.flat()).not.toContain('agentDetail:first')

        await act(async () => written.resolve({ success: true }))
        await settle()
        expect(asked.flat()).toContain('agentDetail:first')
    })

    it('reads the Chief of Staff opened again only once its instructions and its reply length have landed', async () => {
        const instructions = deferred<{ ok: boolean; instructions: string }>()
        const config = deferred<{ success: boolean }>()
        mocks.saveMemberInstructionsAction.mockReturnValueOnce(instructions.promise)
        mocks.updateAgentConfigAction.mockReturnValueOnce(config.promise)
        mocks.readInstructions.mockResolvedValueOnce({ instructions: 'Be brief' })
        const foreman = coworker('foreman', { kind: 'foreman' })
        await show(foreman)
        await act(async () => void mocks.rows?.instructions?.onSave('Be thorough'))
        await act(async () => mocks.rows?.verbosity?.onChange('concise'))
        await act(async () => mocks.bar?.onSave())
        await close()

        asked.length = 0
        await show(foreman)
        expect(mocks.saveMemberInstructionsAction).toHaveBeenCalledWith('Be thorough')
        expect(asked.flat()).not.toContain('memberInstructions')

        await act(async () => instructions.resolve({ ok: true, instructions: 'Be thorough' }))
        await settle()
        expect(asked.flat()).not.toContain('memberInstructions')
        expect(asked.flat()).not.toContain('agentDetail:foreman')

        await act(async () => config.resolve({ success: true }))
        await settle()
        expect(asked.flat()).toEqual(expect.arrayContaining(['memberInstructions', 'agentDetail:foreman']))
    })
})
