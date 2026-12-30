// @vitest-environment happy-dom
import { ENGLISH_MESSAGES } from '@rerun/i18n/messages/en'
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { BrainSelection } from '@/components/brain/selection'

// What the Brain shows for what it loaded and what it was asked to open. Every pane is a stub that
// prints its name and the few props that say which item it holds: the test pins the wiring of the
// workspace, not the panes themselves.

const brain = vi.hoisted(() => ({
    overview: null as unknown,
    pages: new Map<string, unknown>(),
    seen: {} as Record<string, Record<string, unknown>>,
}))

vi.mock('@/app/api/_actions/brain.actions', () => ({
    loadBrainAction: vi.fn(async () => brain.overview),
    readBrainPageAction: vi.fn(async (slug: string) => brain.pages.get(slug) ?? null),
    listBrainProposalsAction: vi.fn(async () => []),
    listBrainFileMetaAction: vi.fn(async () => []),
    deleteBrainPageAction: vi.fn(async () => ({ ok: true })),
    revertBrainPageAction: vi.fn(),
    setBrainFilesMetaAction: vi.fn(),
}))
vi.mock('@/app/api/_actions/workspace-db.actions', () => ({ listWorkspaceTablesAction: vi.fn(async () => [{ name: 'clients' }]) }))
vi.mock('@/lib/data/source', () => ({ tablesOrThrow: (tables: unknown) => tables }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock('@/hooks/useErrorText', async importOriginal => ({ ...(await importOriginal<object>()), useErrorText: () => () => 'error' }))
vi.mock('@/hooks/useBrainAutosave', () => ({ pendingBrainSave: async () => undefined }))
vi.mock('@/hooks/useAgentSkillSummaries', () => ({ invalidateAllAgentSkillSummaries: vi.fn() }))
vi.mock('@/hooks/usePanelUploads', () => ({ usePanelUploads: () => ({ active: false, items: [], totalProgress: 0, enqueue: vi.fn(), cancel: vi.fn(), retry: vi.fn(), cancelAll: vi.fn(), clearFinished: vi.fn() }) }))
vi.mock('@/stores/brain.store', () => ({ useBrainStore: (pick: (state: { version: number; setOpenProposals: () => void }) => unknown) => pick({ version: 0, setOpenProposals: () => {} }) }))
vi.mock('@/components/brain/useSharedFilesTree', () => {
    const files = { knownFiles: [], refresh: async () => undefined }
    return { useSharedFilesTree: () => files }
})
vi.mock('@/components/brain/BrainSidebarFrame', () => {
    const frame = { isMobile: false, closeAfterPick: () => {}, openDrawer: () => {}, searchRef: { current: null }, searchOpen: false, setSearchOpen: () => {} }
    return { useBrainSidebarFrame: () => frame, BrainSidebarFrame: ({ children }: { children: ReactNode }) => children }
})
vi.mock('@/components/ui/panel-steps', () => ({ PanelSteps: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/ui/upload-tray', () => ({ UploadTray: () => null }))
vi.mock('@/components/brain/BrainTopBar', async () => {
    const { createContext } = await import('react')
    return { BrainChromeContext: createContext(null), BrainTopBar: ({ crumbs }: { crumbs: { label: string }[] }) => createElement('nav', null, crumbs.map(crumb => crumb.label).join(' / ')) }
})

// A pane that says which one it is and what it holds.
function stub(name: string, shown: (props: Record<string, unknown>) => unknown = () => '') {
    const Pane = (props: Record<string, unknown>) => {
        brain.seen[name] = props
        return createElement('section', { 'data-pane': name }, `${name} ${String(shown(props) ?? '')}`.trim())
    }
    Pane.displayName = name
    return Pane
}

vi.mock('@/components/brain/BrainPage', () => ({ BrainPage: stub('BrainPage', props => (props.detail as { page: { title: string } }).page.title) }))
vi.mock('@/components/brain/BrainPageHistory', () => ({ BrainPageHistory: stub('BrainPageHistory') }))
vi.mock('@/components/brain/BrainNewPage', () => ({ BrainNewPage: stub('BrainNewPage') }))
vi.mock('@/components/brain/BrainPageParts', () => ({ PageColumn: ({ children }: { children: ReactNode }) => children }))
vi.mock('@/components/brain/BrainProposalsPanel', () => ({ BrainProposalsPanel: stub('BrainProposalsPanel') }))
vi.mock('@/components/brain/BrainPublishedView', () => ({ BrainPublishedView: stub('BrainPublishedView') }))
vi.mock('@/components/brain/BrainSeedForm', () => ({ BrainSeedForm: stub('BrainSeedForm') }))
vi.mock('@/components/brain/BrainBoxView', () => ({ BrainBoxView: stub('BrainBoxView', props => props.spaceId) }))
vi.mock('@/components/brain/BrainFiles', () => ({ BrainFolderView: stub('BrainFolderView', props => props.path), BrainFileView: stub('BrainFileView', props => props.path) }))
vi.mock('@/components/brain/BrainImportDialog', () => ({ BrainImportDialog: () => null }))
vi.mock('@/components/brain/BrainSidebar', () => ({
    BrainSidebar: stub('BrainSidebar', props => (props.pages as unknown[]).length),
    useBrainTab: () => 'pages',
}))
vi.mock('@/components/brain/BrainSkills', () => ({
    BrainSkillsList: stub('BrainSkillsList', props => (props.skills as unknown[]).length),
    BrainSkillPage: stub('BrainSkillPage', props => (props.skill as { slug: string }).slug),
    BrainSkillMissing: stub('BrainSkillMissing', props => props.slug),
    BrainNewSkill: stub('BrainNewSkill'),
    BrainShareSkill: stub('BrainShareSkill'),
}))
vi.mock('@/components/data/SharedDataPanel', () => ({
    SharedDataPanel: stub('SharedDataPanel', props => props.table),
    useSharedTablesEmpty: () => ({ title: 'No tables yet', description: '' }),
}))

const { BrainWorkspace } = await import('./BrainWorkspace')
const { listBrainProposalsAction, readBrainPageAction } = await import('@/app/api/_actions/brain.actions')
const { listWorkspaceTablesAction } = await import('@/app/api/_actions/workspace-db.actions')

const page = (slug: string, title: string) => ({ slug, title, type: 'note', hash: `${slug}-1`, updatedAt: '2026-12-01T10:00:00Z', updatedBy: null, tags: [], createdBy: null, spaceId: null })
const OVERVIEW = {
    available: true,
    pages: [page('alpha', 'Alpha'), page('beta', 'Beta')],
    skills: [{ slug: 'triage', name: 'Triage' }],
    skillsAvailable: true,
    audienceAvailable: true,
    editorsAvailable: true,
    boxes: [],
    coworkers: [],
    files: [],
    openProposals: 0,
}

let root: Root
let host: HTMLDivElement

async function open(request: { selection: BrainSelection | null; data: { table: string } | null } | null = null) {
    const consumed = vi.fn()
    await act(async () => root.render(createElement(BrainWorkspace, { request: request as never, publishedEnabled: true, lastOverview: null, onOverview: () => {}, onRequestConsumed: consumed, onClose: () => {} })))
    await act(async () => {
        for (let i = 0; i < 5; i++) await Promise.resolve()
    })
    return consumed
}

const panes = () => [...host.querySelectorAll('[data-pane]')].map(pane => pane.textContent)

beforeEach(() => {
    vi.clearAllMocks()
    brain.overview = OVERVIEW
    brain.pages = new Map([
        ['alpha', { page: { ...page('alpha', 'Alpha'), body: '' }, revisions: [] }],
        ['beta', { page: { ...page('beta', 'Beta'), body: '' }, revisions: [] }],
    ])
    brain.seen = {}
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
})

afterEach(() => {
    act(() => root.unmount())
    host.remove()
})

describe('the Brain workspace', () => {
    it('opens on its first page once the overview is in, next to the sidebar', async () => {
        await open()

        expect(readBrainPageAction).toHaveBeenCalledWith('alpha')
        expect(panes()).toEqual(['BrainSidebar 2', 'BrainPage Alpha'])
    })

    it('says a page could not be read, then shows it once asked again', async () => {
        vi.mocked(readBrainPageAction).mockRejectedValueOnce(new Error('no answer'))
        await open()
        expect(host.textContent).toContain(ENGLISH_MESSAGES.common.readFailed.title)

        const retry = [...host.querySelectorAll('button')].find(button => button.textContent === ENGLISH_MESSAGES.common.readFailed.retry)
        await act(async () => retry!.click())
        expect(panes()).toContain('BrainPage Alpha')
        expect(host.textContent).not.toContain(ENGLISH_MESSAGES.common.readFailed.title)
    })

    it('says the tables could not be read, a table asked for included, then lists them once asked again', async () => {
        for (const data of [{ table: 'clients' }, null]) {
            vi.mocked(listWorkspaceTablesAction).mockRejectedValueOnce(new Error('no answer'))
            await open({ selection: data ? null : { kind: 'database' }, data })
            expect(host.textContent).toContain(ENGLISH_MESSAGES.brain.workspace.databaseUnavailable)
            expect(host.textContent).not.toContain('No table "clients"')
            expect(host.textContent).not.toContain('No tables yet')
            expect(brain.seen.BrainSidebar!.onRetryTables).toBeTypeOf('function')

            const retry = [...host.querySelectorAll('button')].find(button => button.textContent === ENGLISH_MESSAGES.common.readFailed.retry)
            await act(async () => retry!.click())
            expect(panes()).toContain('SharedDataPanel clients')
            expect(brain.seen.BrainSidebar!.onRetryTables).toBeUndefined()
            await act(async () => root.render(null))
        }
    })

    it('never passes proposals it could not read for none', async () => {
        vi.mocked(listBrainProposalsAction).mockRejectedValueOnce(new Error('no answer'))
        await open({ selection: { kind: 'proposals' }, data: null })
        expect(brain.seen.BrainProposalsPanel).toMatchObject({ proposals: null, error: expect.any(Error) })

        await act(async () => (brain.seen.BrainProposalsPanel!.onRetry as () => void)())
        expect(brain.seen.BrainProposalsPanel).toMatchObject({ proposals: [], error: null })
    })

    it('opens a page of the sidebar', async () => {
        await open()
        await act(async () => (brain.seen.BrainSidebar!.onSelect as (selection: BrainSelection) => void)({ kind: 'page', slug: 'beta' }))

        expect(panes()).toContain('BrainPage Beta')
    })

    it('opens what the app asks for, and says it did', async () => {
        const consumed = await open({ selection: { kind: 'skill', slug: 'triage' }, data: null })

        expect(consumed).toHaveBeenCalledOnce()
        expect(panes()).toContain('BrainSkillPage triage')
    })

    it('opens a table of the database the app asks for', async () => {
        await open({ selection: null, data: { table: 'clients' } })

        expect(panes()).toContain('SharedDataPanel clients')
    })

    it('tells of a skill it does not hold', async () => {
        await open({ selection: { kind: 'skill', slug: 'gone' }, data: null })

        expect(panes()).toContain('BrainSkillMissing gone')
    })

    it('offers to fill a Brain that has no page yet', async () => {
        brain.overview = { ...OVERVIEW, pages: [] }
        await open()

        expect(panes()).toEqual(['BrainSidebar 0', 'BrainSeedForm'])
    })

    it('says the workspace has no machine, without a sidebar', async () => {
        brain.overview = { available: false, reason: 'no_machine' }
        await open()

        expect(panes()).toEqual([])
        expect(host.textContent).toContain(ENGLISH_MESSAGES.brain.workspace.noMachineTitle)
    })

    it('opens the files of an engine too old for pages', async () => {
        brain.overview = { available: false, reason: 'outdated' }
        await open()

        expect(panes()).toEqual(['BrainSidebar 0', 'BrainFolderView'])
    })
})
