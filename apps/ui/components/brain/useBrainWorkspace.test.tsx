// @vitest-environment happy-dom
import { act, createElement, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { BrainOverview } from '@rerun/contracts'

import { answerBootParts } from '@/test/boot-fetch'

// The Brain opened on nine server actions, which Next runs one after the other (RER-1888).

const actions = vi.hoisted(() => ({
    loadBrainAction: vi.fn(() => new Promise(() => {})),
    readBrainPageAction: vi.fn(() => new Promise(() => {})),
    listBrainProposalsAction: vi.fn(() => new Promise(() => {})),
    loadBrainAccessDirectoryAction: vi.fn(() => new Promise(() => {})),
    listWorkspaceTablesAction: vi.fn(() => new Promise(() => {})),
    listWorkspaceFilesAction: vi.fn(() => new Promise(() => {})),
}))
vi.mock('@/app/api/_actions/brain.actions', () => ({ ...actions, listBrainFileMetaAction: vi.fn(), deleteBrainPageAction: vi.fn(), revertBrainPageAction: vi.fn(), setBrainFilesMetaAction: vi.fn(), saveBrainPageAction: vi.fn() }))
vi.mock('@/app/api/_actions/workspace-db.actions', () => actions)
vi.mock('@/app/api/_actions/workspace-file.actions', () => actions)
vi.mock('@/hooks/usePanelUploads', () => ({ usePanelUploads: () => ({ active: false, enqueue: vi.fn() }) }))
vi.mock('@/components/brain/BrainSidebar', () => ({ useBrainTab: () => 'pages' }))
vi.mock('@/components/brain/BrainSidebarFrame', () => {
    const frame = { isMobile: false, closeAfterPick: () => {}, openDrawer: () => {} }
    return { useBrainSidebarFrame: () => frame }
})
vi.mock('@/components/data/SharedDataPanel', () => ({ useSharedTablesEmpty: () => ({ title: '', description: '' }) }))
vi.unmock('@/lib/boot/read-boot-part')

const { useBrainWorkspace } = await import('./useBrainWorkspace')

const page = (slug: string) => ({ slug, title: slug, type: 'note', hash: `${slug}-1`, updatedAt: '2026-12-01T10:00:00Z', updatedBy: null, tags: [], createdBy: null, spaceId: null })
const overviewOf = (...slugs: string[]) => ({ available: true, pages: slugs.map(page), openProposals: 1, boxes: [], coworkers: [], files: [], skills: [], skillsAvailable: true, audienceAvailable: true, editorsAvailable: true, historyAvailable: true, pageAccessAvailable: true })

let overview: unknown
const answers = (key: string): unknown => {
    if (key.startsWith('brainPage:')) return { page: { ...page(key.slice('brainPage:'.length)), body: '' }, revisions: [] }
    return { brainOverview: overview, sharedTables: { success: true, tables: [] }, sharedFiles: { entries: [{ name: 'deck.pdf', type: 'file', size: 1, modified: '' }], path: '' }, brainProposalList: [{ id: 'p1', slug: 'alpha' }], brainAccess: { members: [] } }[key]
}

let brain: ReturnType<typeof useBrainWorkspace>
let kept: BrainOverview | null
const keep = (next: BrainOverview) => void (kept = next)
const noop = () => {}
function Brain() {
    const shown = useBrainWorkspace({ request: null, publishedEnabled: true, lastOverview: kept, onOverview: keep, onRequestConsumed: noop, onClose: noop })
    useEffect(() => void (brain = shown))
    return null
}

let root: Root
const open = async () => {
    await act(async () => root.render(createElement(Brain)))
    // What a read changes renders as its `act` ends, and may ask for the next one.
    for (let round = 0; round < 4; round++) await act(async () => void (await new Promise(resolve => setTimeout(resolve, 40))))
}

beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    overview = overviewOf('alpha', 'beta')
    kept = null
    root = createRoot(document.createElement('div'))
})

afterEach(async () => {
    await act(async () => root.unmount())
    vi.restoreAllMocks()
})

describe('the Brain as it opens', () => {
    it('reads the workspace in one GET, then its first page, without a server action', async () => {
        const asked = answerBootParts(answers)
        await open()

        expect(asked[0]?.toSorted()).toEqual(['brainOverview', 'sharedFiles', 'sharedTables'])
        expect(asked.slice(1).flat().toSorted()).toEqual(['brainAccess', 'brainPage:alpha', 'brainProposalList'])
        for (const action of Object.values(actions)) expect(action).not.toHaveBeenCalled()
        expect(brain.pageState?.detail?.page.slug).toBe('alpha')
        expect(brain.files.entriesOf('')?.map(entry => entry.name)).toEqual(['deck.pdf'])
        expect(brain.proposals).toHaveLength(1)
        expect(kept).toEqual(overview)
    })

    it('opens again on what it last held while it reads it anew', async () => {
        kept = overviewOf('alpha', 'beta') as unknown as BrainOverview
        const late = new Promise(() => {})
        const asked = answerBootParts(key => (key === 'brainOverview' ? late : answers(key)))
        await open()

        expect(asked[0]).toEqual(expect.arrayContaining(['brainOverview', 'brainPage:alpha']))
        expect(brain.pages.map(({ slug }) => slug)).toEqual(['alpha', 'beta'])
        expect(brain.pageState?.detail?.page.slug).toBe('alpha')
    })

    it('leaves a page that was deleted since for the first one left', async () => {
        kept = overviewOf('retired', 'beta') as unknown as BrainOverview
        overview = overviewOf('beta')
        answerBootParts(key => (key === 'brainPage:retired' ? null : answers(key)))
        await open()

        expect(brain.selection).toEqual({ kind: 'page', slug: 'beta' })
        expect(brain.pageState?.detail?.page.slug).toBe('beta')
    })

    it('says in its own words that the tables could not be read', async () => {
        vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('no', { status: 502 }))
        await open()

        expect(brain.tables).toEqual([])
        expect(brain.tablesError).toBe('Could not reach the machine of this workspace.')
    })
})
