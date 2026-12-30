'use client'

import { useErrorText, useThrownText } from '@/hooks/useErrorText'
import { deleteBrainPageAction, listBrainFileMetaAction, revertBrainPageAction, setBrainFilesMetaAction } from '@/app/api/_actions/brain.actions'
import { type BrainNewPageDraft } from '@/components/brain/BrainNewPage'
import { useBrainTab } from '@/components/brain/BrainSidebar'
import { useBrainSidebarFrame } from '@/components/brain/BrainSidebarFrame'
import { selectionKey, type BrainSelection } from '@/components/brain/selection'
import { useSharedFilesTree } from '@/components/brain/useSharedFilesTree'
import { useSharedTablesEmpty } from '@/components/data/SharedDataPanel'
import { pendingBrainSave } from '@/hooks/useBrainAutosave'
import { usePanelUploads } from '@/hooks/usePanelUploads'
import { readBootPart, readBootPartFor } from '@/lib/boot/read-boot-part'
import { tablesOrThrow, type DataFocus } from '@/lib/data/source'
import type { BrainPageDetail } from '@/lib/engine/client'
import type { EngineDbTable } from '@/lib/engine/types'
import type { UploadEntry } from '@/lib/files/upload'
import { importedPaths, type ImportFile } from '@/lib/brain/import'
import { allTags, EMPTY_FILING, type BrainFiling } from '@/lib/brain/items'
import { useBrainStore } from '@/stores/brain.store'
import { bestEffort, type BrainAccessMember, type BrainFileMeta, type BrainOverview, type BrainPageSummary, type BrainProposal, type BrainSkill } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'

// What the rest of the app asks the Brain to open on: a page, a section, a table of the database.
export type BrainRequest = { selection: BrainSelection | null; data: DataFocus | null }

// `error` is what a read threw with no page in hand; one already shown stays as it was.
type PageState = { slug: string; detail: BrainPageDetail | null; missing: boolean; error?: unknown; version: number }

// A read that failed outright, the machine down or the network gone, rather than a box that answered.
type Overview = BrainOverview | { available: false; reason: 'unreachable' }

const UNREACHABLE: Overview = { available: false, reason: 'unreachable' }

const toSummary = ({ slug, title, type, hash, updatedAt, updatedBy, tags, createdBy, spaceId, access }: BrainPageDetail['page']): BrainPageSummary => ({ slug, title, type, hash, updatedAt, updatedBy, tags, createdBy, spaceId, access })

export type BrainWorkspaceProps = {
    request: BrainRequest | null
    publishedEnabled: boolean
    // What the Brain last held, shown while it is read again: its dialog keeps it from one opening to the next.
    lastOverview: BrainOverview | null
    onOverview: (overview: BrainOverview) => void
    onRequestConsumed: () => void
    onClose: () => void
}

// The Brain's state: what it loaded, what is open in it, and every change made from its panes.
export function useBrainWorkspace({ request, publishedEnabled, lastOverview, onOverview, onRequestConsumed, onClose }: BrainWorkspaceProps) {
    const t = useTranslations('brain')
    const errorText = useErrorText()
    const thrownText = useThrownText()
    const sharedTablesEmpty = useSharedTablesEmpty()
    const setOpenProposals = useBrainStore(s => s.setOpenProposals)
    const sidebarFrame = useBrainSidebarFrame()
    const { isMobile, closeAfterPick, openDrawer } = sidebarFrame
    const [overview, setOverview] = useState<Overview | null>(lastOverview)
    useEffect(() => {
        if (overview?.available) onOverview(overview)
    }, [overview, onOverview])
    const [proposals, setProposals] = useState<BrainProposal[] | null>(null)
    const [proposalsError, setProposalsError] = useState<unknown>(null)
    const [selection, setSelection] = useState<BrainSelection | null>(null)
    const [pageState, setPageState] = useState<PageState | null>(null)
    const [dataFocus, setDataFocus] = useState<DataFocus | null>(null)
    const [tables, setTables] = useState<EngineDbTable[] | null>(null)
    const [tablesError, setTablesError] = useState<string | null>(null)
    const [seeding, setSeeding] = useState(false)
    // Set while a new page is being written; null once it is created or left.
    const [newPageDraft, setNewPageDraft] = useState<BrainNewPageDraft | null>(null)
    const [uploadDir, setUploadDir] = useState('')
    // The Box the import files what comes in under; undefined while the import is closed.
    const [importSpaceId, setImportSpaceId] = useState<string | null | undefined>(undefined)
    // A fresh import each time it opens, without cutting its closing animation short.
    const [importRun, setImportRun] = useState(0)
    const openImport = useCallback((spaceId: string | null) => {
        setImportSpaceId(spaceId)
        setImportRun(run => run + 1)
    }, [])
    const selectionRef = useRef(selection)
    useEffect(() => {
        selectionRef.current = selection
    })
    const files = useSharedFilesTree()

    const pages = useMemo(() => (overview?.available ? overview.pages : []), [overview])
    const skills = useMemo(() => (overview?.available ? overview.skills : []), [overview])
    const skillsAvailable = overview?.available ? overview.skillsAvailable : false
    const audienceAvailable = overview?.available ? overview.audienceAvailable : false
    const pageAccessAvailable = overview?.available ? overview.pageAccessAvailable : false
    // The members a page's access offers, read once the engine keeps who reads a page.
    const [accessMembers, setAccessMembers] = useState<BrainAccessMember[] | null>(null)
    useEffect(() => {
        if (!pageAccessAvailable || accessMembers) return
        bestEffort(
            readBootPart('brainAccess').then(directory => setAccessMembers(directory?.members ?? null)),
            'brain access directory not read',
        )
    }, [pageAccessAvailable, accessMembers])
    const titles = useMemo(() => new Map(pages.map(page => [page.slug, page.title])), [pages])
    const filing = useMemo<BrainFiling>(() => (overview?.available ? { boxes: overview.boxes, coworkers: overview.coworkers, files: overview.files } : EMPTY_FILING), [overview])
    const tagSuggestions = useMemo(() => allTags(pages, filing.files), [pages, filing.files])
    const sidebarTab = useBrainTab(selection, filing)

    const reloadOverview = useCallback(async (): Promise<Overview> => {
        const next = await readBootPart('brainOverview').catch(() => UNREACHABLE)
        setOverview(next)
        if (next.available) setOpenProposals(next.openProposals)
        return next
    }, [setOpenProposals])

    const reloadTables = useCallback(async () => {
        try {
            const list = tablesOrThrow(await readBootPart('sharedTables'))
            setTables(list)
            setTablesError(null)
            return list
        } catch (err) {
            setTables(current => current ?? [])
            setTablesError(thrownText(err, t('workspace.unreachableFallback')))
            return []
        }
    }, [t, thrownText])

    const retryTables = useCallback(() => {
        setTables(null)
        setTablesError(null)
        void reloadTables()
    }, [reloadTables])

    const reloadProposals = useCallback(async () => {
        setProposalsError(null)
        try {
            const list = await readBootPart('brainProposalList')
            setProposals(list)
            setOpenProposals(list.length)
        } catch (err) {
            setProposalsError(err)
        }
    }, [setOpenProposals])

    // Two quick clicks fire two reads, and the later-resolving one would otherwise win.
    const readSeq = useRef(0)
    const loadPage = useCallback(async (slug: string) => {
        const seq = ++readSeq.current
        setPageState(current => (current?.slug === slug && !current.error ? current : { slug, detail: null, missing: false, version: 0 }))
        await pendingBrainSave(slug)
        const { detail, error } = await readBootPartFor('brainPage', slug).then(
            read => ({ detail: read, error: null }),
            (thrown: unknown) => ({ detail: null, error: thrown }),
        )
        if (seq !== readSeq.current) return
        if (error) return setPageState(current => (current?.slug === slug && !current.detail ? { ...current, error } : current))
        setPageState(current => ({ slug, detail, missing: !detail, version: (current?.slug === slug ? current.version : 0) + 1 }))
    }, [])

    const select = useCallback(
        (next: BrainSelection, { keepSidebar = false }: { keepSidebar?: boolean } = {}) => {
            if ((next.kind === 'page' || next.kind === 'new-page') && selectionKey(selectionRef.current) === selectionKey(next)) {
                if (!keepSidebar) closeAfterPick()
                return
            }
            setSelection(next)
            setNewPageDraft(next.kind === 'new-page' ? { title: '', type: 'note', spaceId: next.spaceId ?? null } : null)
            if (!keepSidebar) closeAfterPick()
            if (next.kind === 'page') void loadPage(next.slug)
        },
        [loadPage, closeAfterPick],
    )

    const consumeRequest = useCallback(
        (incoming: BrainRequest) => {
            setDataFocus(incoming.data)
            if (incoming.data?.table) select({ kind: 'table', name: incoming.data.table })
            else if (incoming.selection && (incoming.selection.kind !== 'published' || publishedEnabled)) select(incoming.selection)
            onRequestConsumed()
        },
        [select, onRequestConsumed, publishedEnabled],
    )

    const openFirstPage = useCallback(
        (from: Overview) => {
            const first = from.available ? from.pages[0]?.slug : undefined
            if (first) return select({ kind: 'page', slug: first })
            setSelection(null)
            setPageState(null)
        },
        [select],
    )

    // A request made before mount is the first selection; one made while open replaces the current.
    const mountRequest = useRef(request)
    // The page opened from the last overview, which may be gone from the one being read.
    const openedFromLast = useRef<string | null>(null)
    const loadWorkspace = useCallback(() => {
        void reloadTables()
        return reloadOverview().then(next => {
            if (next.available) void reloadProposals()
            const shown = selectionRef.current
            const gone = next.available && shown?.kind === 'page' && shown.slug === openedFromLast.current && !next.pages.some(page => page.slug === shown.slug)
            if (shown && !gone) return next
            if (!next.available && next.reason === 'outdated') select({ kind: 'folder', path: '' })
            else openFirstPage(next)
            return next
        })
    }, [reloadTables, reloadOverview, reloadProposals, select, openFirstPage])

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        void loadWorkspace()
        if (mountRequest.current) consumeRequest(mountRequest.current)
        else if (lastOverview?.available && lastOverview.pages[0]) {
            openedFromLast.current = lastOverview.pages[0].slug
            openFirstPage(lastOverview)
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps -- opened once: a new `loadWorkspace` or `consumeRequest` must not load the workspace again
    }, [])

    useEffect(() => {
        if (!request || request === mountRequest.current) return
        consumeRequest(request)
    }, [request, consumeRequest])

    // The Rerun agent wrote the brain from its chat while this was open. The open page only reloads
    // if it is the one that changed, so a page nobody touched keeps its caret.
    const brainVersion = useBrainStore(s => s.version)
    const seenBrainVersion = useRef(brainVersion)
    const pageStateRef = useRef(pageState)
    useEffect(() => {
        pageStateRef.current = pageState
    })
    useEffect(() => {
        if (brainVersion === seenBrainVersion.current) return
        seenBrainVersion.current = brainVersion
        void reloadOverview().then(next => {
            if (next.available) void reloadProposals()
        })
        const open = pageStateRef.current
        if (!open?.detail) return
        const seq = ++readSeq.current
        bestEffort(
            readBootPartFor('brainPage', open.slug).then(detail => {
                if (seq !== readSeq.current || detail?.page.hash === open.detail?.page.hash) return
                setPageState(current => (current?.slug === open.slug ? { slug: open.slug, detail, missing: !detail, version: current.version + 1 } : current))
            }),
            'brain page not read again',
        )
    }, [brainVersion, reloadOverview, reloadProposals])

    const changeSkills = useCallback(
        (update: (skills: BrainSkill[]) => BrainSkill[]) => setOverview(current => (current?.available ? { ...current, skills: update(current.skills) } : current)),
        [],
    )

    const filedFiles = useCallback((list: BrainFileMeta[]) => setOverview(current => (current?.available ? { ...current, files: list } : current)), [])

    const uploads = usePanelUploads({
        target: useMemo(() => ({ kind: 'shared' }) as const, []),
        currentPath: uploadDir,
        onDirectoryChanged: path => {
            void files.refresh(path)
            void listBrainFileMetaAction().then(list => list && filedFiles(list))
        },
    })

    // A folder or a .zip lands outside the open directory, so nothing above reloads for it: the tree
    // and the filing are read again once the whole batch is in.
    const refreshFiles = files.refresh
    const wasUploading = useRef(false)
    useEffect(() => {
        if (uploads.active) {
            wasUploading.current = true
            return
        }
        if (!wasUploading.current) return
        wasUploading.current = false
        void refreshFiles('')
        void listBrainFileMetaAction().then(list => list && filedFiles(list))
    }, [uploads.active, refreshFiles, filedFiles])

    const upload = useCallback(
        (entries: UploadEntry[], dir: string) => {
            setUploadDir(dir)
            uploads.enqueue(entries, dir)
        },
        [uploads],
    )

    // The filing lands first: the files then show under their Box as they arrive. A filing the
    // engine refuses still lets the files in, unfiled.
    const importFiles = useCallback(
        async (picked: ImportFile[], tags: string[], spaceId: string | null) => {
            const filed = await setBrainFilesMetaAction({ paths: importedPaths(picked), tags, spaceId })
            if (filed.ok) filedFiles(filed.value)
            else toast.error(t('import.filingFailed'))
            upload(picked.map(file => file.entry), '')
        },
        [filedFiles, upload, t],
    )

    const openPage = useCallback((slug: string) => select({ kind: 'page', slug }), [select])
    const openFile = useCallback((path: string) => select({ kind: 'file', path }), [select])

    const savedPage = useCallback((detail: BrainPageDetail) => {
        setPageState(current => (current?.slug === detail.page.slug ? { ...current, detail, missing: false } : current))
        setOverview(current => {
            if (!current?.available) return current
            const summary = toSummary(detail.page)
            const known = current.pages.some(page => page.slug === summary.slug)
            return { ...current, pages: known ? current.pages.map(page => (page.slug === summary.slug ? summary : page)) : [...current.pages, summary] }
        })
    }, [])

    const createdPage = useCallback(
        (detail: BrainPageDetail) => {
            savedPage(detail)
            setPageState({ slug: detail.page.slug, detail, missing: false, version: 1 })
            setSelection({ kind: 'page', slug: detail.page.slug })
            setNewPageDraft(null)
            void reloadOverview()
        },
        [savedPage, reloadOverview],
    )

    const deletePage = useCallback(
        async (slug: string) => {
            const result = await deleteBrainPageAction(slug)
            if (!result.ok) {
                toast.error(errorText(result, t('workspace.deleteFailed')))
                return
            }
            openFirstPage(await reloadOverview())
        },
        [reloadOverview, openFirstPage, t, errorText],
    )

    const restore = useCallback(
        async (slug: string, revisionId: string) => {
            const result = await revertBrainPageAction(slug, revisionId)
            if (!result.ok) {
                toast.error(errorText(result))
                return
            }
            setPageState(current => ({ slug, detail: result.detail, missing: false, version: (current?.version ?? 0) + 1 }))
            setSelection({ kind: 'page', slug })
            void reloadOverview()
        },
        [reloadOverview, errorText],
    )

    const tableDropped = useCallback(
        async (name: string) => {
            const remaining = await reloadTables()
            const next = remaining.find(table => table.name !== name)
            select(next ? { kind: 'table', name: next.name } : { kind: 'database' })
        },
        [reloadTables, select],
    )

    // The database on its own has nothing to show but its first table, once the tables are listed.
    useEffect(() => {
        if (selection?.kind !== 'database' || !tables?.[0]) return
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setSelection({ kind: 'table', name: tables[0].name })
    }, [selection, tables])

    const proposalDecided = useCallback(
        (proposal: BrainProposal, decision: 'accept' | 'dismiss') => {
            setProposals(current => {
                const remaining = (current ?? []).filter(item => item.id !== proposal.id)
                setOpenProposals(remaining.length)
                return remaining
            })
            if (decision === 'accept') void reloadOverview()
        },
        [reloadOverview, setOpenProposals],
    )

    // Without a machine, or with one that does not answer, there is no page, file or table to list:
    // the sidebar goes and the main panel says why.
    const offline = overview && !overview.available && overview.reason !== 'outdated' ? overview.reason : null

    const chrome = useMemo(() => ({ onClose, onToggleSidebar: isMobile && !offline ? openDrawer : null }), [onClose, isMobile, offline, openDrawer])

    const available = overview?.available ?? false
    const noPagesYet = available && pages.length === 0

    return { t, sharedTablesEmpty, sidebarFrame, overview, proposals, proposalsError, reloadProposals, selection, setSelection, pageState, dataFocus, setDataFocus, tables, tablesError, retryTables, seeding, setSeeding, newPageDraft, setNewPageDraft, importSpaceId, setImportSpaceId, importRun, openImport, selectionRef, files, pages, skills, skillsAvailable, audienceAvailable, accessMembers, titles, filing, tagSuggestions, sidebarTab, reloadOverview, loadPage, select, loadWorkspace, changeSkills, filedFiles, uploads, upload, importFiles, openPage, openFile, savedPage, createdPage, deletePage, restore, tableDropped, proposalDecided, offline, chrome, available, noPagesYet }
}

export type BrainWorkspaceState = ReturnType<typeof useBrainWorkspace>
