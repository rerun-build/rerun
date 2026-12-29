// @vitest-environment happy-dom
import { MotionGlobalConfig } from 'motion/react'
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { IsoAgent } from '@/lib/board/types'
import { trackConfigSave } from '@/lib/agents/pending-config-saves'
import { answerBootParts } from '@/test/boot-fetch'

// The panel reads a coworker's soul from its engine, which can answer late. Moved to another coworker
// in the meantime, it used to fill its form with the first one's soul, and Save wrote it onto the second.

const reads = vi.hoisted(() => ({
    getAgentDetailAction: vi.fn(() => new Promise(() => {})),
    listAgentVariablesAction: vi.fn(() => new Promise(() => {})),
    loadMemberInstructionsAction: vi.fn(() => new Promise(() => {})),
    getAgentRoutesSupportAction: vi.fn(() => new Promise(() => {})),
    getAgentBackupsSupportAction: vi.fn(() => new Promise(() => {})),
    listAgentSharesAction: vi.fn(() => new Promise(() => {})),
}))

const writes = vi.hoisted(() => ({ updateAgentConfigAction: vi.fn(), saveMemberInstructionsAction: vi.fn() }))

vi.unmock('@/lib/boot/read-boot-part')
vi.mock('@/app/api/_actions/agent.actions', () => ({
    ...reads,
    activateAgentAction: vi.fn(),
    deactivateAgentAction: vi.fn(),
    updateAgentConfigAction: writes.updateAgentConfigAction,
    updateAgentKeysAction: vi.fn(),
}))
vi.mock('@/app/api/_actions/member-instructions.actions', () => ({ ...reads, saveMemberInstructionsAction: writes.saveMemberInstructionsAction }))
vi.mock('@/app/api/_actions/agent-routes.actions', () => reads)
vi.mock('@/app/api/_actions/agent-backups.actions', () => reads)
vi.mock('@/app/api/_actions/agent-share.actions', () => reads)
vi.mock('@/app/api/_actions/foreman-name.actions', () => ({ renameForemanAction: vi.fn() }))
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }))
vi.mock('@/hooks/useErrorText', async importOriginal => ({ ...(await importOriginal<object>()), useErrorText: () => () => 'error' }))
vi.mock('@/hooks/useBoxAccess', () => ({ useCanOnAgent: () => true }))
vi.mock('@/hooks/useBoxManageReason', () => ({ useAgentPermissionReason: () => undefined }))
vi.mock('@/hooks/useEntitlements', () => ({ useEntitlements: () => ({ noFreeAgentSlot: false }) }))
vi.mock('@/stores/board.store', () => ({ useBoardStore: (select: (state: Record<string, unknown>) => unknown) => select({ renameAgent: vi.fn(), _localActivateAgent: vi.fn(), _localDeactivateAgent: vi.fn() }) }))
vi.mock('@/stores/notifications.store', () => ({ useNotificationsStore: (select: (state: Record<string, unknown>) => unknown) => select({ openNotifications: vi.fn() }) }))
vi.mock('@/stores/foreman.store', () => ({ useForemanStore: { getState: () => ({ setName: vi.fn() }) } }))
vi.mock('@/components/agent/AgentVariables', () => ({ AgentVariables: () => null }))
vi.mock('@/components/agent/share/SharedLinksSection', () => ({ SharedLinksSection: () => null }))
vi.mock('@/components/agent/AgentAccessRow', () => ({ AgentAccessRow: () => null }))
vi.mock('@/components/agent/routes/CoworkerRoutesSection', () => ({ CoworkerRoutesSection: () => null }))
vi.mock('@/components/agent/backups/CoworkerBackupsSection', () => ({ CoworkerBackupsSection: () => null }))
vi.mock('@/components/dialogs/DeleteAgentDialog', () => ({ DeleteAgentDialog: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/ui/tooltip', () => ({ TooltipDisabledReason: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/ui/input', () => ({ Input: ({ label: _label, hideRequired: _hide, ...props }: Record<string, unknown>) => createElement('input', props) }))
vi.mock('@/components/ui/markdown-textarea', () => ({
    MarkdownTextarea: ({ name, value, onChange }: { name: string; value: string; onChange: (event: unknown) => void }) => createElement('textarea', { 'data-field': name, value, onChange }),
}))

const { AgentPanelSettings } = await import('./AgentPanelSettings')

MotionGlobalConfig.skipAnimations = true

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
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
})

afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
    vi.restoreAllMocks()
})

const settle = () => act(async () => void (await new Promise(resolve => setTimeout(resolve, 60))))
const open = (agent: IsoAgent) => act(async () => root.render(createElement(AgentPanelSettings, { agent })))
const close = () => act(async () => root.render(null))
const save = () => act(async () => void container.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
const type = (field: string, value: string) =>
    act(async () => {
        const textarea = container.querySelector<HTMLTextAreaElement>(`[data-field="${field}"]`)!
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(textarea, value)
        textarea.dispatchEvent(new Event('input', { bubbles: true }))
    })
const soul = () => container.querySelector<HTMLTextAreaElement>('[data-field="soul"]')?.value

const settingsOf = (key: string): unknown => {
    const [part, id] = key.split(':')
    return { agentDetail: detail(`soul of ${id}`), agentVariables: [], agentRoutesSupport: true, agentBackupsSupport: true, agentShares: { ok: true, shares: [] }, memberInstructions: { instructions: 'Be brief' } }[part]
}

describe('AgentPanelSettings', () => {
    it('never fills the form of a coworker with the soul of the one before', async () => {
        const late = deferred<ReturnType<typeof detail>>()
        answerBootParts(key => (key === 'agentDetail:first' ? late.promise : settingsOf(key)))

        await open(coworker('first'))
        await settle()
        await open(coworker('second'))
        await settle()
        await act(async () => late.resolve(detail('soul of first')))
        await settle()

        expect(soul()).toBe('soul of second')
    })

    // Next runs the server actions of a tab one after the other: five of them took as long as the five
    // together, up to 17 s at the top of the hour (RER-1888).
    it('reads all it shows of a coworker in one GET, without a server action', async () => {
        const asked = answerBootParts(settingsOf)
        await open(coworker('first'))
        await settle()

        expect(asked.map(parts => parts.toSorted())).toEqual([['agentBackupsSupport:first', 'agentDetail:first', 'agentRoutesSupport:first', 'agentShares', 'agentVariables:first']])
        for (const read of Object.values(reads)) expect(read).not.toHaveBeenCalled()
        expect(soul()).toBe('soul of first')
    })

    it('reads the person\'s own instructions with the rest for the Chief of Staff', async () => {
        const asked = answerBootParts(settingsOf)
        await open({ ...coworker('foreman'), kind: 'foreman' })
        await settle()

        expect(asked).toHaveLength(1)
        expect(asked[0]).toContain('memberInstructions')
        expect(container.querySelector<HTMLTextAreaElement>('[data-field="instructions"]')?.value).toBe('Be brief')
    })

    it('reads a coworker only once its last save has landed', async () => {
        const save = deferred<void>()
        void trackConfigSave('first', save.promise)
        const asked = answerBootParts(settingsOf)
        await open(coworker('first'))
        await settle()
        expect(asked.flat()).not.toContain('agentDetail:first')

        await act(async () => save.resolve())
        await settle()
        expect(asked.flat()).toContain('agentDetail:first')
    })

    it('reads a coworker opened again only once the form it saved has landed', async () => {
        const written = deferred<{ success: true }>()
        writes.updateAgentConfigAction.mockReturnValueOnce(written.promise)
        answerBootParts(settingsOf)
        await open(coworker('first'))
        await settle()
        await type('soul', 'a new soul')
        await save()
        await close()

        const asked = answerBootParts(settingsOf)
        await open(coworker('first'))
        await settle()
        expect(writes.updateAgentConfigAction).toHaveBeenCalledWith('first', { soul: 'a new soul', verbosity: 'normal' })
        expect(asked.flat()).not.toContain('agentDetail:first')

        await act(async () => written.resolve({ success: true }))
        await settle()
        expect(asked.flat()).toContain('agentDetail:first')
    })

    it('reads the Chief of Staff opened again only once the instructions, then the form, have landed', async () => {
        const instructions = deferred<{ ok: true; instructions: string }>()
        const config = deferred<{ success: true }>()
        writes.saveMemberInstructionsAction.mockReturnValueOnce(instructions.promise)
        writes.updateAgentConfigAction.mockReturnValueOnce(config.promise)
        const foreman: IsoAgent = { ...coworker('foreman'), kind: 'foreman' }
        answerBootParts(settingsOf)
        await open(foreman)
        await settle()
        await type('instructions', 'Be thorough')
        await save()
        await close()

        const asked = answerBootParts(settingsOf)
        await open(foreman)
        await settle()
        expect(writes.saveMemberInstructionsAction).toHaveBeenCalledWith('Be thorough')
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
