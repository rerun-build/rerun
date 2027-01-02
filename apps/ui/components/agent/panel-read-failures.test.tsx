// @vitest-environment happy-dom
import { act, createElement as h, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { randomUuid } from '@/lib/random-uuid'
import { READ_LIMIT_MS } from '@/lib/reads/time-limit'
import { answerHub, BLOCKED } from '@/test/hub-fetch'

// Every panel of a coworker's card reads as it opens. A read that failed, or that the hub never answered,
// left its skeleton for good or passed for an empty list ("Empty directory", no routine): each screen now
// says it within the limit and reads again on Try again (RER-1951).

vi.unmock('@/lib/boot/read-boot-part')
vi.unmock('@/lib/reads/read-from-hub')
vi.mock('motion/react', async original => (await import('@/test/motion-mock')).motionMock({ original: await original<object>() }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/app/api/_actions/addons.actions', () => ({}))
const clearMemoriesAction = vi.hoisted(() => vi.fn())
vi.mock('@/app/api/_actions/agent.actions', () => ({ clearMemoriesAction }))
vi.mock('@/app/api/_actions/agent-routines.actions', () => ({}))
vi.mock('@/app/api/_actions/coworker-email.actions', () => ({}))
vi.mock('@/app/api/_actions/custom-mcp.actions', () => ({}))
vi.mock('@/app/api/_actions/data-views.actions', () => ({}))
vi.mock('@/app/api/_actions/file.actions', () => ({}))
vi.mock('@/app/api/_actions/foreman-checkins.actions', () => ({}))
vi.mock('@/app/api/_actions/foreman-conversation.actions', () => ({}))
vi.mock('@/app/api/_actions/messages-trigger.actions', () => ({}))
vi.mock('@/app/api/_actions/publish.actions', () => ({}))
vi.mock('@/app/api/_actions/services.actions', () => ({}))
vi.mock('@/app/api/_actions/session.actions', () => ({}))
vi.mock('@/app/api/_actions/thread-folders.actions', () => ({}))
vi.mock('@/app/api/_actions/vault.actions', () => ({}))
vi.mock('@/app/api/_actions/workspace-db.actions', () => ({}))
vi.mock('@/components/agent/AgentRunHistory', () => ({ adoptRunSession: vi.fn(), RunHistoryList: () => null }))
vi.mock('@/components/agent/McpOAuthAuthorize', () => ({ McpOAuthAuthorize: () => null }))
vi.mock('@/components/agent/McpServerEditor', () => ({ McpServerEditor: () => null }))
vi.mock('@/components/agent/RunModelField', () => ({ RunModelField: () => null, useRunModel: () => ({}) }))
vi.mock('@/components/agent/email/CoworkerEmailLine', () => ({ CoworkerEmailLine: ({ email }: { email: { address: string } }) => h('p', null, email.address) }))
vi.mock('@/components/agent/sheet/AgentCard', () => ({ CardRowButton: ({ label, detail, onClick }: { label: string; detail?: string; onClick: () => void }) => h('button', { onClick }, label, ': ', detail) }))
vi.mock('@/components/agent/sheet/AgentView', () => ({ AgentViewHeader: () => null }))
vi.mock('@/components/computers/useMentionComputers', () => ({ useMentionComputers: () => ({ computers: [] }) }))
vi.mock('@/components/files/FileDetail', () => ({ FileDetail: () => null }))
vi.mock('@/components/files/FileGrid', () => ({ FileGrid: ({ entries }: { entries: { name: string }[] }) => h('ul', null, entries.map(entry => h('li', { key: entry.name }, entry.name))) }))
vi.mock('@/components/published/PublishedRowMenu', () => ({ PublishedRowMenu: () => null }))
vi.mock('@/components/published/PublishedThumb', () => ({ PublishedThumb: () => null }))
vi.mock('@/components/published/ShareDialog', () => ({ ShareDialog: () => null }))
vi.mock('@/components/routines/RoutineMenu', () => ({ RoutineMenu: () => null }))
vi.mock('@/components/services/RequestConnectorDialog', () => ({ RequestConnectorDialog: () => null }))
vi.mock('@/components/services/ServiceConfigForm', () => ({ ServiceConfigForm: () => null }))
vi.mock('@/components/services/ServiceList', () => ({ ServiceList: ({ services }: { services: { name: string }[] }) => h('ul', null, services.map(service => h('li', { key: service.name }, service.name))) }))
vi.mock('@/components/services/useAskCoworkerInBrowser', () => ({ useAskCoworkerInBrowser: () => undefined }))
vi.mock('@/components/ui/panel-steps', () => ({ PanelSteps: ({ children }: { children: ReactNode }) => h('div', null, children) }))
vi.mock('@/hooks/useBoxAccess', () => ({ useCanOnAgent: () => true, useCan: () => true }))
vi.mock('@/hooks/useBoxManageReason', () => ({ useAgentPermissionReason: () => undefined }))
vi.mock('@/hooks/useCatalogServices', () => ({ useCatalogServices: () => ({ resolved: new Map() }) }))
vi.mock('@/hooks/useForemanName', () => ({ useForemanName: () => ({ named: 'no', name: '' }) }))
vi.mock('@/hooks/useMcpServerStatuses', () => ({ useMcpServerStatuses: () => ({ statuses: new Map(), loading: false }), refreshMcpServerStatuses: () => {} }))
vi.mock('@/hooks/usePanelUploads', () => ({ usePanelUploads: () => ({ items: [], active: false, enqueue: () => {} }) }))
vi.mock('@/components/ui/upload-tray', () => ({ UploadTray: () => null }))
vi.mock('@/supabase/session/SessionProvider', () => ({ useSession: () => ({ workspace: { id: 1, timezone: 'UTC' } }) }))
vi.mock('@rerun/ui/foreman', () => ({ RoutineList: ({ routines }: { routines: { name: string; slug: string }[] }) => h('ul', null, routines.map(routine => h('li', { key: routine.slug }, routine.name))), routineKey: (routine: { slug: string }) => routine.slug }))
vi.mock('@rerun/ui/iso-grid', () => ({ AgentBuddy: () => null }))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
globalThis.IntersectionObserver ??= class {
    observe() {}
    disconnect() {}
} as never

const { AgentPanelData } = await import('./AgentPanelData')
const { AgentPanelFiles } = await import('./AgentPanelFiles')
const { AgentPanelMcp } = await import('./AgentPanelMcp')
const { AgentPanelMemories } = await import('./AgentPanelMemories')
const { AgentPanelScheduled } = await import('./AgentPanelScheduled')
const { AgentPanelServices } = await import('./AgentPanelServices')
const { AgentPanelTriggers } = await import('./AgentPanelTriggers')
const { AgentChatsList } = await import('./sheet/AgentChatsList')
const { MessagesTriggerEditor } = await import('./messages-trigger/MessagesTriggerEditor')
const { CoworkerEmail } = await import('./email/CoworkerEmail')
const { AgentPublishedPanel } = await import('@/components/published/AgentPublishedPanel')
const { ForemanCheckinsRow, ForemanCheckinsScreen } = await import('@/components/foreman/ForemanCheckins')
const { forgetLastKnown } = await import('@/lib/reads/last-known')
const { useAddonsStore } = await import('@/stores/addons.store')
const { ForemanRoutines } = await import('@/components/foreman/ForemanRoutines')

const routine = { agentId: 'scout', slug: 'digest', name: 'Morning digest', enabled: true, cron: '0 8 * * *', runAt: null, timezone: 'UTC', everyWeeks: null, weeksFrom: null, lastRunAt: null, kind: 'instruction', runsOn: null, runsTask: false }
const boardView = { id: 'by-stage', name: 'By stage', layout: 'board', groupBy: 'stage', fields: { title: 'company' } }

const thread = { id: 't1', agentId: 'scout', engineSessionId: 'engine-t1', title: 'Quarterly review', status: 'idle', updatedAt: '2026-12-29T12:00:00Z', source: 'dashboard', originAgentId: null, originAgentName: null, automationName: null, outcome: null, kind: 'thread', createdAt: '2026-12-29T12:00:00Z', firstMessage: null, archivedAt: null }

const slack = { slug: 'slack', connected: true, accounts: [{ id: 'a1', name: 'Team Slack', status: 'active' }], coworkers: [{ id: 'scout', name: 'Scout', accountId: 'a1', events: ['mention'] }], team: [], rules: {}, cost: null }

const HEALTHY: Record<string, unknown> = {
    addons: { ok: true, value: [slack] },
    machineAddons: { ok: true, value: [] },
    agentConnectors: { services: [{ key: 'notion', slug: 'notion', name: 'Notion', category: 'docs', icon: null, status: 'active', authMethods: [] }], custom: [] },
    agentVault: { attached: [], available: [{ id: 'v1', kind: 'secret', name: 'Vault key', slug: null, status: 'active', envKeys: [], tokens: [], mcpServers: [] }], canAttach: true },
    agentDetail: { config: { mcpServers: [{ name: 'weather', transport: 'http', url: 'https://weather.test' }] } },
    catalogPage: [{ slug: 'linear', name: 'Linear', category: 'dev', icon: null }],
    agentTables: { success: true, tables: [{ name: 'leads', columns: [{ name: 'company', type: 'TEXT', pk: false, notnull: false }] }] },
    tableViews: { success: true, views: [] },
    agentTableRows: { columns: ['company'], rows: [{ __rowid: 1, company: 'Acme' }], total: 1 },
    tableGroups: { success: true, groups: [{ value: 'won', total: 1 }] },
    tableSources: null,
    agentFiles: { entries: [{ name: 'report.pdf', type: 'file', size: 1, modified: '' }], path: '' },
    agentPublished: [{ slug: 'page', title: 'Landing page', url: 'https://page.test', path: 'index.html', scope: 'agent', access: 'public', updatedAt: '2026-12-01T00:00:00.000Z' }],
    agentRoutines: { routines: [routine], canRename: true },
    workspaceRoutines: { routines: [routine], canRename: true },
    agentOutcomes: {},
    agentTriggers: [{ slug: 'lead', name: 'New lead', enabled: true, methods: ['POST'], fireCount: 2, lastFiredAt: null }],
    linkedMacs: { open: true, macs: [{ id: 'mac1', name: 'Studio', manageable: true }], engineTooOld: false },
    macChats: { state: 'ready', chats: [] },
    agentMemories: [{ id: 'm1', content: 'Prefers short answers' }],
    memoryRecall: [{ id: 'm2', content: 'Works from Lyon' }],
    foremanCheckins: { available: true, proactive: { enabled: true, connectionId: null, model: null }, nextAt: null, checkins: [], canClear: true },
    threadPage: { entries: [thread], before: null },
    threadFolders: { folders: [], available: true },
    threadPlaces: { chats: 1, fromCoworkers: 0, routines: [] },
    agentArchived: { entries: [], total: 0 },
    conversationsDeletable: true,
    agentEmail: { address: 'scout@mail.test', workspaceReceives: true },
}

type Screen = {
    screen: string
    render: () => ReactNode
    // The read that goes wrong; the others answer.
    read: string
    content: string
    // What this screen shows when there is nothing: never on a read that failed.
    empty?: string
    answers?: Record<string, unknown>
}

const agentId = 'scout'
const data = () => h(AgentPanelData, { agentId })
const SCREENS: Screen[] = [
    { screen: 'Apps', render: () => h(AgentPanelServices, { agentId, agentName: 'Scout' }), read: 'agentConnectors', content: 'Notion' },
    { screen: 'Apps, its catalog', render: () => h(AgentPanelServices, { agentId, agentName: 'Scout' }), read: 'catalogPage', content: 'Linear' },
    { screen: 'Apps, its Vault', render: () => h(AgentPanelServices, { agentId, agentName: 'Scout' }), read: 'agentVault', content: 'Vault key' },
    { screen: 'Apps, its add-ons', render: () => h(AgentPanelServices, { agentId, agentName: 'Scout' }), read: 'addons', content: 'Slack' },
    { screen: 'MCP', render: () => h(AgentPanelMcp, { agentId }), read: 'agentDetail', content: 'weather', empty: 'No MCP servers' },
    { screen: 'Database, its tables', render: data, read: 'agentTables', content: 'Acme', empty: 'No tables yet' },
    { screen: 'Database, its views', render: data, read: 'tableViews', content: 'Acme' },
    { screen: 'Database, its rows', render: data, read: 'agentTableRows', content: 'Acme', empty: 'No rows' },
    { screen: 'Database, a board', render: data, read: 'tableGroups', content: 'Acme', empty: 'No rows', answers: { tableViews: { success: true, views: [boardView] } } },
    { screen: 'Files', render: () => h(AgentPanelFiles, { agentId }), read: 'agentFiles', content: 'report.pdf', empty: 'Empty directory' },
    { screen: 'Published', render: () => h(AgentPublishedPanel, { agentId, agentName: 'Scout' }), read: 'agentPublished', content: 'Landing page' },
    { screen: 'Routines of a coworker', render: () => h(AgentPanelScheduled, { agentId, agentName: 'Scout', onOpenSession: () => {} }), read: 'agentRoutines', content: 'Morning digest' },
    { screen: 'Routines of the Chief of Staff', render: () => h(ForemanRoutines, { docked: true }), read: 'workspaceRoutines', content: 'Morning digest' },
    { screen: 'Triggers', render: () => h(AgentPanelTriggers, { agentId, agentName: 'Scout', onOpenSession: () => {} }), read: 'agentTriggers', content: 'New lead', empty: 'No triggers' },
    { screen: 'Triggers, its add-ons', render: () => h(AgentPanelTriggers, { agentId, agentName: 'Scout', onOpenSession: () => {} }), read: 'addons', content: 'Slack', empty: 'No triggers' },
    { screen: 'New iMessage trigger, its Macs', render: () => h(MessagesTriggerEditor, { agentId, onDone: () => {}, onBack: () => {} }), read: 'linkedMacs', content: 'Any new message', empty: 'No Mac linked' },
    { screen: 'New iMessage trigger, its conversations', render: () => h(MessagesTriggerEditor, { agentId, onDone: () => {}, onBack: () => {} }), read: 'macChats', content: 'Any new message' },
    { screen: 'Memories', render: () => h(AgentPanelMemories, { agentId }), read: 'agentMemories', content: 'Prefers short answers', empty: 'No memories yet' },
    { screen: 'Conversations', render: () => h(AgentChatsList, { agentId, agentName: 'Scout', activeSessionId: null, initialFilter: 'all', onSelect: () => {}, onRename: async () => true, onThreadGone: () => {}, onCreateNew: () => {}, onClose: () => {} }), read: 'threadPage', content: 'Quarterly review', empty: 'No chat yet' },
    { screen: 'Check-ins', render: () => h(ForemanCheckinsScreen, { name: 'Chief of Staff', avatar: null, onBack: () => {}, onClose: () => {} }), read: 'foremanCheckins', content: 'Check in now' },
    { screen: 'E-mail', render: () => h(CoworkerEmail, { agentId: randomUuid(), name: 'Scout' }), read: 'agentEmail', content: 'scout@mail.test' },
]

const FAILED = /Could not load this|Engine unreachable|Could not reach the engine/
let container: HTMLDivElement
let root: Root

// The answer of `/api/bootstrap` streams in over real ticks of the event loop, which no fake timer moves.
const streamIn = async () => {
    for (let tick = 0; tick < 10; tick++) await new Promise(resolve => setImmediate(resolve))
}
// In steps: a read asked once another one answered leaves on its own timer.
const pass = async (ms: number) => {
    for (let step = 0; step < 4; step++) {
        await act(async () => {
            await vi.advanceTimersByTimeAsync(ms / 4)
            await streamIn()
        })
    }
}
const shown = () => container.textContent ?? ''
const skeletons = () => container.querySelectorAll('[data-slot="skeleton"]').length
const tryAgain = () => {
    const button = [...container.querySelectorAll('button')].find(each => each.textContent === 'Try again')
    if (!button) throw new Error(`No Try again in: ${shown()}`)
    return act(async () => button.click())
}

async function open(element: ReactNode) {
    await act(async () => root.render(element))
    await pass(1_000)
}

beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    localStorage.clear()
    forgetLastKnown()
    useAddonsStore.setState(useAddonsStore.getInitialState())
    container = document.createElement('div')
    document.body.append(container)
    root = createRoot(container)
})

afterEach(async () => {
    act(() => root.unmount())
    container.remove()
    // A batch of reads still gathering would wait for its timer in the next test.
    await vi.runOnlyPendingTimersAsync()
    vi.useRealTimers()
    vi.restoreAllMocks()
})

describe.each(SCREENS)('$screen', ({ render, read, content, empty, answers }) => {
    let broken: 'fails' | 'blocks' | null

    beforeEach(() => {
        broken = null
        answerHub(name => {
            if (name === read && broken === 'blocks') return BLOCKED
            if (name === read && broken === 'fails') throw new Error('engine down')
            if (!(name in HEALTHY)) throw new Error(`No answer for ${name}`)
            return answers?.[name] ?? HEALTHY[name]
        })
    })

    it('shows what it read', async () => {
        await open(render())
        expect(shown()).toContain(content)
        expect(shown()).not.toMatch(FAILED)
    })

    it('says a read that failed, never as an empty screen, and reads again on Try again', async () => {
        broken = 'fails'
        await open(render())
        expect(shown()).toMatch(FAILED)
        expect(skeletons()).toBe(0)
        expect(shown()).not.toContain('Count')
        if (empty) expect(shown()).not.toContain(empty)

        broken = null
        await tryAgain()
        await pass(1_000)
        expect(shown()).toContain(content)
        expect(shown()).not.toMatch(FAILED)
    })

    it('stops waiting for a read the hub never answers, and reads again on Try again', async () => {
        broken = 'blocks'
        await open(render())
        expect(shown()).not.toMatch(FAILED)

        await pass(READ_LIMIT_MS)
        expect(shown()).toMatch(FAILED)
        expect(skeletons()).toBe(0)

        broken = null
        await tryAgain()
        await pass(1_000)
        expect(shown()).toContain(content)
    })
})

describe('a search of the memories', () => {
    it('says a search that failed, never as no match, and searches again on Try again', async () => {
        let down = true
        answerHub(name => {
            if (name === 'memoryRecall' && down) throw new Error('engine down')
            return HEALTHY[name]
        })
        await open(h(AgentPanelMemories, { agentId }))
        const input = container.querySelector('input')!
        await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'city')
            input.dispatchEvent(new Event('input', { bubbles: true }))
        })
        await act(async () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
        await pass(1_000)
        expect(shown()).toMatch(FAILED)
        expect(shown()).not.toContain('No matches')

        down = false
        await tryAgain()
        await pass(1_000)
        expect(shown()).toContain('Works from Lyon')
    })
})

describe('clearing the memories', () => {
    let down: boolean
    const clearAll = async () => {
        await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Clear all memories"]')!.click())
        await pass(1_000)
        const confirm = document.querySelector<HTMLButtonElement>('[role="alertdialog"] [data-slot="alert-dialog-action"]')
        if (!confirm) throw new Error(`No confirmation in: ${document.body.textContent}`)
        await act(async () => confirm.click())
        await pass(1_000)
    }

    beforeEach(async () => {
        down = false
        answerHub(name => {
            if (down) throw new Error('engine down')
            return HEALTHY[name]
        })
        await open(h(AgentPanelMemories, { agentId }))
        down = true
    })

    it('takes them off the screen, even when the list cannot be read again', async () => {
        clearMemoriesAction.mockResolvedValue({ success: true })
        await clearAll()
        expect(shown()).not.toContain('Prefers short answers')
        expect(shown()).toContain('No memories yet')
    })

    it('leaves them there and says so when the machine refused', async () => {
        clearMemoriesAction.mockResolvedValue({ success: false, error: 'Failed to clear memories', code: 'clearMemoriesFailed' })
        await clearAll()
        expect(shown()).toContain('Prefers short answers')
        expect(toast.error).toHaveBeenCalledWith('Failed to clear memories')
    })
})

describe('the check-ins row of the card', () => {
    it('stays there to open the screen that reads them again', async () => {
        answerHub(() => {
            throw new Error('engine down')
        })
        const onOpen = vi.fn()
        await open(h(ForemanCheckinsRow, { active: true, onOpen }))
        expect(shown()).toMatch(FAILED)
        act(() => container.querySelector('button')!.click())
        expect(onOpen).toHaveBeenCalled()
    })
})

// Every read of the panel hangs at once when the hub does not answer: the first one given up on used to
// start the catalog again, for 15 s more of skeletons.
describe('Apps while the hub answers nothing at all', () => {
    it('says so at the limit, then shows its apps and its catalog on Try again', async () => {
        let silent = true
        answerHub(name => (silent ? BLOCKED : HEALTHY[name]))
        await open(h(AgentPanelServices, { agentId, agentName: 'Scout' }))
        await pass(READ_LIMIT_MS)
        expect(shown()).toMatch(FAILED)
        expect(skeletons()).toBe(0)

        silent = false
        await tryAgain()
        await pass(1_000)
        expect(shown()).toContain('Notion')
        expect(shown()).toContain('Linear')
    })
})
