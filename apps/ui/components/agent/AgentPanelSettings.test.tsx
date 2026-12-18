// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { IsoAgent } from '@/lib/board/types'

// The panel reads a coworker's soul from its engine, which can answer late. Moved to another coworker
// in the meantime, it used to fill its form with the first one's soul, and Save wrote it onto the second.

const mocks = vi.hoisted(() => ({
    getAgentDetailAction: vi.fn(),
    canManageAgent: vi.fn(() => true),
    boxManageReason: vi.fn<() => string | undefined>(() => undefined),
    compactionProps: vi.fn<(props: { agentId: string; detail: unknown; manageReason?: string }) => void>(),
}))

vi.mock('@/app/api/_actions/agent.actions', () => ({
    getAgentDetailAction: mocks.getAgentDetailAction,
    activateAgentAction: vi.fn(),
    deactivateAgentAction: vi.fn(),
    listAgentVariablesAction: vi.fn(() => new Promise(() => {})),
    updateAgentConfigAction: vi.fn(),
    updateAgentKeysAction: vi.fn(),
}))
vi.mock('@/app/api/_actions/member-instructions.actions', () => ({ loadMemberInstructionsAction: vi.fn(async () => null), saveMemberInstructionsAction: vi.fn() }))
vi.mock('@/app/api/_actions/foreman-name.actions', () => ({ renameForemanAction: vi.fn() }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/hooks/useErrorText', () => ({ useErrorText: () => () => 'error' }))
vi.mock('@/hooks/useBoxAccess', () => ({ useCanManageAgent: () => mocks.canManageAgent() }))
vi.mock('@/hooks/useBoxManageReason', () => ({ useBoxManageReason: () => mocks.boxManageReason() }))
vi.mock('@/hooks/useEntitlements', () => ({ useEntitlements: () => ({ noFreeAgentSlot: false }) }))
vi.mock('@/stores/board.store', () => ({ useBoardStore: (select: (state: Record<string, unknown>) => unknown) => select({ renameAgent: vi.fn(), _localActivateAgent: vi.fn(), _localDeactivateAgent: vi.fn() }) }))
vi.mock('@/stores/notifications.store', () => ({ useNotificationsStore: (select: (state: Record<string, unknown>) => unknown) => select({ openNotifications: vi.fn() }) }))
vi.mock('@/stores/foreman.store', () => ({ useForemanStore: { getState: () => ({ setName: vi.fn() }) } }))
vi.mock('@/components/agent/AgentVariables', () => ({ AgentVariables: () => null }))
vi.mock('@/components/agent/share/SharedLinksSection', () => ({ SharedLinksSection: () => null }))
vi.mock('@/components/agent/AgentAccessRow', () => ({ AgentAccessRow: () => null }))
vi.mock('@/components/agent/routes/CoworkerRoutesSection', () => ({ CoworkerRoutesSection: () => null }))
vi.mock('@/components/agent/backups/CoworkerBackupsSection', () => ({ CoworkerBackupsSection: () => null }))
vi.mock('@/components/agent/CoworkerCompactionSection', () => ({
    CoworkerCompactionSection: (props: { agentId: string; detail: unknown; manageReason?: string }) => {
        mocks.compactionProps(props)
        return createElement('div', { 'data-testid': 'compaction-section', 'data-agent': props.agentId })
    },
}))
vi.mock('@/components/dialogs/DeleteAgentDialog', () => ({ DeleteAgentDialog: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/ui/tooltip', () => ({ TooltipDisabledReason: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/ui/input', () => ({ Input: ({ label: _label, hideRequired: _hide, ...props }: Record<string, unknown>) => createElement('input', props) }))
vi.mock('@/components/ui/markdown-textarea', () => ({
    MarkdownTextarea: ({ name, value, onChange }: { name: string; value: string; onChange: (event: unknown) => void }) => createElement('textarea', { 'data-field': name, value, onChange }),
}))

const { AgentPanelSettings } = await import('./AgentPanelSettings')

const coworker = (id: string): IsoAgent => ({ id, name: id, handle: null, description: null, templateId: null, status: 'idle', position: { col: 0, row: 0 }, workspaceId: 7, spaceId: 'box', disabledAt: null, disabledReason: null })
const detail = (soul: string) => ({ soul, config: { verbosity: 'normal' } })

function deferred<T>() {
    let resolve!: (value: T) => void
    const promise = new Promise<T>(done => (resolve = done))
    return { promise, resolve }
}

let container: HTMLDivElement
let root: Root

beforeEach(() => {
    mocks.getAgentDetailAction.mockReset()
    mocks.canManageAgent.mockReset().mockReturnValue(true)
    mocks.boxManageReason.mockReset().mockReturnValue(undefined)
    mocks.compactionProps.mockReset()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
})

describe('AgentPanelSettings', () => {
    it('never fills the form of a coworker with the soul of the one before', async () => {
        const late = deferred<ReturnType<typeof detail>>()
        mocks.getAgentDetailAction.mockImplementation(async (id: string) => (id === 'first' ? late.promise : detail('soul of second')))

        await act(async () => root.render(createElement(AgentPanelSettings, { agent: coworker('first') })))
        await act(async () => root.render(createElement(AgentPanelSettings, { agent: coworker('second') })))
        await act(async () => late.resolve(detail('soul of first')))

        expect(container.querySelector<HTMLTextAreaElement>('[data-field="soul"]')?.value).toBe('soul of second')
    })

    it('renders the compaction section with loaded detail and forwards manageReason when read-only', async () => {
        mocks.canManageAgent.mockReturnValue(false)
        mocks.boxManageReason.mockReturnValue('Box managers only')
        const loaded = { soul: 'helper', config: { verbosity: 'normal', compactionTriggerTokens: 250_000 } }
        mocks.getAgentDetailAction.mockResolvedValue(loaded)

        await act(async () => root.render(createElement(AgentPanelSettings, { agent: coworker('alpha') })))

        expect(container.querySelector('[data-testid="compaction-section"]')?.getAttribute('data-agent')).toBe('alpha')
        expect(mocks.compactionProps).toHaveBeenLastCalledWith({ agentId: 'alpha', detail: loaded, manageReason: 'Box managers only' })
    })

    it('hides the compaction section when a coworker is switched off or unreachable after switching', async () => {
        const loaded = { soul: 'helper', config: { verbosity: 'normal', compactionTriggerTokens: 300_000 } }
        mocks.getAgentDetailAction.mockImplementation(async (id: string) => (id === 'first' ? loaded : null))

        await act(async () => root.render(createElement(AgentPanelSettings, { agent: { ...coworker('first'), disabledAt: '2026-12-16T00:00:00Z' } })))
        expect(container.querySelector('[data-testid="compaction-section"]')).toBeNull()

        await act(async () => root.render(createElement(AgentPanelSettings, { agent: coworker('first') })))
        expect(container.querySelector('[data-testid="compaction-section"]')?.getAttribute('data-agent')).toBe('first')

        await act(async () => root.render(createElement(AgentPanelSettings, { agent: coworker('second') })))
        expect(container.querySelector('[data-testid="compaction-section"]')).toBeNull()
    })
})
