'use client'

import type { BrainNewPageDraft } from '@/components/brain/BrainNewPage'
import { useBoxLabel } from '@/components/brain/BrainItemProperties'
import { BrainTabBar, BrainTabPanel } from '@/components/brain/BrainTabBar'
import { Chevron, Count, EmptyLine, FolderRows, SectionHeader, SHOWN_WITHOUT_HOVER, SidebarRow, fileIcon } from '@/components/brain/BrainSidebarRows'
import { RestrictedMark } from '@/components/brain/BrainPageAccess'
import { brainTabFor, brainTabOf, type BrainSelection, type BrainTabValue } from '@/components/brain/selection'
import type { SharedFilesTree } from '@/components/brain/useSharedFilesTree'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ReadErrorLine } from '@/components/ui/read-error'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { fileMetaOf, type BrainFiling } from '@/lib/brain/items'
import { BRAIN_PAGE_ICONS } from '@/lib/brain/page-icons'
import { isCardType } from '@/lib/brain/labels'
import { boxOfItem, filesOfBox, hubPath, humanizeTableName, mobileApi, pagesOfBox } from '@rerun/contracts'
import type { EngineDbTable } from '@/lib/engine/types'
import { downloadBlob } from '@/lib/files/download-blob'
import { useErrorText } from '@/hooks/useErrorText'
import { BoxIcon, BrainIcon, DatabaseIcon, DownloadIcon, FileIcon, FileTextIcon, FolderIcon, GlobeIcon, InboxIcon, LayersIcon, PlusIcon, SearchIcon, Share2Icon, TableIcon, UploadIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'
import type { BrainPageSummary, BrainSkill } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'
import { useMemo, useState, type Ref } from 'react'

type BrainSidebarProps = {
    pages: BrainPageSummary[]
    skills?: BrainSkill[]
    // False on a box from before the Brain's skills: nothing there can write one.
    skillsAvailable?: boolean
    // False on a box from before the Brain: the files and the database still work there.
    pagesAvailable: boolean
    selection: BrainSelection | null
    tab: BrainTabValue
    openProposals: number
    publishedEnabled: boolean
    files: SharedFilesTree
    // Null while the shared database is being listed.
    tables: EngineDbTable[] | null
    // Set when the tables could not be read.
    onRetryTables?: () => void
    filing: BrainFiling
    // The page being written, shown in its Box until it is created.
    newPageDraft: BrainNewPageDraft | null
    searchRef: Ref<HTMLInputElement>
    // Held by the workspace, whose ⌘K opens it even before a phone's drawer mounts this sidebar.
    searchOpen: boolean
    onSearchOpenChange: (open: boolean) => void
    // keepSidebar: a tab picked in a phone's drawer opens its view and leaves the drawer on its list.
    onSelect: (selection: BrainSelection, options?: { keepSidebar?: boolean }) => void
    // Opens the import, set to file what comes in under this Box (null for everyone).
    onImport: (spaceId: string | null) => void
}

const NO_SKILLS: BrainSkill[] = []

// The open tab follows the selection, except a Box's file opened from Pages, which Pages also lists.
// Held by the workspace: a phone's drawer unmounts the sidebar each time it closes.
export function useBrainTab(selection: BrainSelection | null, filing: BrainFiling): BrainTabValue {
    const [tab, setTab] = useState(() => brainTabOf(selection))
    const [seenSelection, setSeenSelection] = useState(selection)
    if (selection !== seenSelection) {
        setSeenSelection(selection)
        setTab(brainTabFor(selection, tab, path => boxOfItem(fileMetaOf(path, filing.files)?.spaceId, filing.boxes) !== null))
    }
    return tab
}

function ProposalsBadge({ count }: { count: number }) {
    return <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-medium text-white tabular-nums">{count}</span>
}

// What the workspace shares, one kind of thing at a time as Notion's top bar does: the company pages
// and what agents proposed, the skills, the shared folder and the shared database.
export function BrainSidebar({ pages, skills = NO_SKILLS, skillsAvailable = false, pagesAvailable, selection, tab, openProposals, publishedEnabled, files, tables, onRetryTables, filing, newPageDraft, searchRef, searchOpen, onSearchOpenChange, onSelect, onImport }: BrainSidebarProps) {
    const t = useTranslations('brain.sidebar')
    const errorText = useErrorText()
    const tCrumbs = useTranslations('brain.crumbs')
    const boxLabel = useBoxLabel()
    const [query, setQuery] = useState('')
    const [exporting, setExporting] = useState(false)
    const everyone = pagesOfBox(null, pages, filing.boxes)
    const card = everyone.filter(page => isCardType(page.type))
    const products = everyone.filter(page => page.type === 'product')
    const others = everyone.filter(page => !isCardType(page.type) && page.type !== 'product')
    // Null until the person folds or unfolds it: open then only while one of them is selected.
    const [productsExpanded, setProductsExpanded] = useState<boolean | null>(null)
    // A Box nobody folded or unfolded yet is open while it holds what is selected.
    const [boxesExpanded, setBoxesExpanded] = useState<Record<string, boolean>>({})
    // A page started in a Box, from wherever, unfolds it once so its row shows, even if it was folded.
    const draftBoxId = newPageDraft?.spaceId ?? null
    const [unfoldedForDraft, setUnfoldedForDraft] = useState(draftBoxId)
    if (draftBoxId !== unfoldedForDraft) {
        setUnfoldedForDraft(draftBoxId)
        if (draftBoxId) setBoxesExpanded(current => ({ ...current, [draftBoxId]: true }))
    }
    const results = useMemo(() => {
        const needle = query.trim().toLowerCase()
        if (!needle) return null
        return {
            pages: pages.filter(page => page.title.toLowerCase().includes(needle) || page.slug.includes(needle)),
            skills: skills.filter(skill => skill.name.toLowerCase().includes(needle) || skill.slug.includes(needle)),
            files: files.knownFiles.filter(file => file.path.toLowerCase().includes(needle)).slice(0, 30),
            tables: (tables ?? []).filter(table => table.name.toLowerCase().includes(needle) || humanizeTableName(table.name).toLowerCase().includes(needle)),
        }
    }, [query, pages, skills, files.knownFiles, tables])

    const isSelected = (page: BrainPageSummary) => (selection?.kind === 'page' || selection?.kind === 'history') && selection.slug === page.slug
    // A shop's catalogue brings up to 25 product pages: folded away, they leave the other pages in view.
    const productsOpen = productsExpanded ?? products.some(isSelected)
    const isFileSelected = (path: string) => (selection?.kind === 'file' || selection?.kind === 'folder') && selection.path === path

    const pageRow = (page: BrainPageSummary, depth = 0) => (
        <SidebarRow
            key={page.slug}
            icon={BRAIN_PAGE_ICONS[page.type]}
            label={page.title}
            depth={depth}
            leading={depth > 0 ? <span className="w-3.5 shrink-0" /> : undefined}
            active={isSelected(page)}
            trailing={page.access && <RestrictedMark />}
            onClick={() => onSelect({ kind: 'page', slug: page.slug })}
        />
    )

    const boxRows = (boxId: string) => {
        const boxPages = pagesOfBox(boxId, pages, filing.boxes)
        const boxFiles = filesOfBox(boxId, filing.files)
        const draft = newPageDraft?.spaceId === boxId ? newPageDraft : null
        const holdsSelection = Boolean(draft) || boxPages.some(isSelected) || boxFiles.some(file => isFileSelected(file.path)) || (selection?.kind === 'box' && selection.spaceId === boxId)
        const open = boxesExpanded[boxId] ?? holdsSelection
        const box = filing.boxes.find(entry => entry.id === boxId) ?? null
        const name = boxLabel(box)
        const newPageHere = () => {
            setBoxesExpanded(current => ({ ...current, [boxId]: true }))
            onSelect({ kind: 'new-page', spaceId: boxId })
        }
        return (
            <div key={boxId}>
                <SidebarRow
                    icon={BoxIcon}
                    label={name}
                    active={selection?.kind === 'box' && selection.spaceId === boxId}
                    expanded={open}
                    leading={
                        <button
                            type="button"
                            aria-label={open ? t('collapse', { name }) : t('expand', { name })}
                            onClick={event => {
                                event.stopPropagation()
                                setBoxesExpanded(current => ({ ...current, [boxId]: !open }))
                            }}
                            className="-ms-0.5 flex size-4 shrink-0 items-center justify-center rounded hover:bg-foreground/10"
                        >
                            <Chevron open={open} />
                        </button>
                    }
                    trailing={
                        <>
                            <span className="group-hover/row:hidden">
                                <Count value={boxPages.length + boxFiles.length + (draft ? 1 : 0)} />
                            </span>
                            <Button
                                size="icon-xs"
                                variant="ghost"
                                aria-label={t('newPageIn', { name })}
                                title={t('newPageIn', { name })}
                                className={cn('hidden size-5 shrink-0 text-muted-foreground hover:bg-foreground/10 hover:text-foreground group-hover/row:flex max-sm:size-7', SHOWN_WITHOUT_HOVER)}
                                onClick={event => {
                                    event.stopPropagation()
                                    newPageHere()
                                }}
                            >
                                <PlusIcon />
                            </Button>
                        </>
                    }
                    onClick={() => {
                        setBoxesExpanded(current => ({ ...current, [boxId]: true }))
                        onSelect({ kind: 'box', spaceId: boxId })
                    }}
                />
                {open && boxPages.map(page => pageRow(page, 1))}
                {open && draft && (
                    <SidebarRow
                        icon={BRAIN_PAGE_ICONS[draft.type]}
                        label={draft.title.trim() || tCrumbs('untitled')}
                        placeholder={!draft.title.trim()}
                        fresh
                        depth={1}
                        leading={<span className="w-3.5 shrink-0" />}
                        active
                        onClick={() => selection && onSelect(selection)}
                    />
                )}
                {open &&
                    boxFiles.map(file => {
                        const folder = file.kind === 'dir'
                        return (
                            <SidebarRow
                                key={file.path}
                                icon={fileIcon(file)}
                                label={file.path.split('/').pop() ?? file.path}
                                tooltip={file.path}
                                depth={1}
                                leading={<span className="w-3.5 shrink-0" />}
                                active={isFileSelected(file.path)}
                                draggableFile={folder ? undefined : { path: file.path, name: file.path.split('/').pop() ?? file.path }}
                                onClick={() => onSelect({ kind: folder ? 'folder' : 'file', path: file.path })}
                            />
                        )
                    })}
                {open && <SidebarRow icon={PlusIcon} label={t('newPage')} depth={1} leading={<span className="w-3.5 shrink-0" />} active={false} onClick={newPageHere} />}
            </div>
        )
    }

    const skillRow = (skill: BrainSkill) => <SidebarRow key={skill.slug} icon={LayersIcon} label={skill.name} active={(selection?.kind === 'skill' || selection?.kind === 'skill-history') && selection.slug === skill.slug} onClick={() => onSelect({ kind: 'skill', slug: skill.slug })} />

    const tableRow = (table: EngineDbTable) => (
        <SidebarRow
            key={table.name}
            icon={TableIcon}
            label={humanizeTableName(table.name)}
            tooltip={table.name}
            active={selection?.kind === 'table' && selection.name === table.name}
            onClick={() => onSelect({ kind: 'table', name: table.name })}
        />
    )

    const proposalsRow = <SidebarRow icon={InboxIcon} label={t('proposals')} active={selection?.kind === 'proposals'} onClick={() => onSelect({ kind: 'proposals' })} trailing={openProposals > 0 && <ProposalsBadge count={openProposals} />} />
    const publishedRow = publishedEnabled && <SidebarRow icon={GlobeIcon} label={t('published')} active={selection?.kind === 'published'} onClick={() => onSelect({ kind: 'published' })} />
    // Through the app's fetch, which names the tab's workspace; the pages are text, the ZIP stays small.
    const downloadAllPages = async () => {
        if (exporting) return
        setExporting(true)
        try {
            const res = await fetch(hubPath(mobileApi.exportBrainPages, {})).catch(() => null)
            if (res?.ok) return downloadBlob(await res.blob(), 'brain-pages.zip')
            toast.error(errorText((await res?.json().catch(() => null)) ?? {}))
        } finally {
            setExporting(false)
        }
    }
    const everyoneActions = pagesAvailable && (
        <div className="flex items-center">
            <Button size="icon-xs" variant="ghost" disabled={exporting} aria-busy={exporting} onClick={() => void downloadAllPages()} aria-label={t('downloadAllPages')} title={t('downloadAllPages')}>
                {exporting ? <Spinner /> : <DownloadIcon />}
            </Button>
            <Button size="icon-xs" variant="ghost" onClick={() => onSelect({ kind: 'new-page' })} aria-label={t('newPage')} title={t('newPage')}>
                <PlusIcon />
            </Button>
        </div>
    )
    const importAction = (
        <Button size="icon-xs" variant="ghost" onClick={() => onImport(null)} aria-label={t('import')} title={t('importHint')}>
            <UploadIcon />
        </Button>
    )
    const shareSkillAction = (
        <Button size="icon-xs" variant="ghost" onClick={() => onSelect({ kind: 'share-skill' })} aria-label={t('shareSkill')} title={t('shareSkill')}>
            <Share2Icon />
        </Button>
    )

    const companyRows = pagesAvailable ? (
        <>
            {card.map(page => pageRow(page))}
            {products.length > 0 && (
                <>
                    <SidebarRow
                        icon={BRAIN_PAGE_ICONS.product}
                        label={t('products')}
                        active={false}
                        expanded={productsOpen}
                        leading={<Chevron open={productsOpen} className="-ms-0.5 shrink-0" />}
                        trailing={<Count value={products.length} />}
                        onClick={() => setProductsExpanded(!productsOpen)}
                    />
                    {productsOpen && products.map(page => pageRow(page, 1))}
                </>
            )}
            {others.map(page => pageRow(page))}
            <SidebarRow icon={PlusIcon} label={t('newPage')} active={selection?.kind === 'new-page' && !newPageDraft?.spaceId} onClick={() => onSelect({ kind: 'new-page' })} />
        </>
    ) : (
        <EmptyLine>{t('notOnBox')}</EmptyLine>
    )

    const skillRows = (
        <>
            {skills.map(skillRow)}
            {skills.length === 0 && <EmptyLine>{t('noSkills')}</EmptyLine>}
            <SidebarRow icon={PlusIcon} label={t('newSkill')} active={selection?.kind === 'new-skill'} onClick={() => onSelect({ kind: 'new-skill' })} />
        </>
    )

    const boxesRows = filing.boxes.map(box => boxRows(box.id))
    const fileRows = <FolderRows dir="" depth={0} files={files} selection={selection} onSelect={onSelect} />
    const tableRows =
        tables === null ? (
            <div className="flex h-7 items-center px-2">
                <Skeleton className="h-3 w-24" />
            </div>
        ) : tables.length ? (
            tables.map(tableRow)
        ) : onRetryTables ? (
            <ReadErrorLine onRetry={onRetryTables} className="px-2 py-1" />
        ) : (
            <EmptyLine>{t('noTables')}</EmptyLine>
        )
    const showSkills = pagesAvailable && skillsAvailable
    const showBoxes = pagesAvailable && filing.boxes.length > 0

    const searchResults = results && (
        <>
            <SectionHeader label={t('pages')} />
            {results.pages.length ? results.pages.map(page => pageRow(page)) : <EmptyLine>{t('noPageMatches')}</EmptyLine>}
            {results.skills.length > 0 && (
                <>
                    <SectionHeader label={t('skills')} />
                    {results.skills.map(skillRow)}
                </>
            )}
            <SectionHeader label={t('files')} />
            {results.files.length ? (
                results.files.map(file => <SidebarRow key={file.path} icon={FileIcon} label={file.path} active={selection?.kind === 'file' && selection.path === file.path} draggableFile={file} onClick={() => onSelect({ kind: 'file', path: file.path })} />)
            ) : (
                <EmptyLine>{t('noFileMatches')}</EmptyLine>
            )}
            <SectionHeader label={t('tables')} />
            {results.tables.length ? results.tables.map(tableRow) : <EmptyLine>{t('noTableMatches')}</EmptyLine>}
        </>
    )

    // Only the open tab spells its name, and picking one opens its own view.
    const firstPage = everyone[0] ?? pages[0]
    const tabOpens: Record<BrainTabValue, BrainSelection> = {
        // A box from before the Brain can write no page: its proposals say there is nothing to review.
        pages: !pagesAvailable ? { kind: 'proposals' } : firstPage ? { kind: 'page', slug: firstPage.slug } : { kind: 'new-page' },
        skills: { kind: 'skills' },
        files: { kind: 'folder', path: '' },
        data: { kind: 'database' },
    }
    const tabs = [
        { value: 'pages' as const, label: t('tabs.pages'), icon: FileTextIcon, dot: openProposals > 0 },
        ...(showSkills ? [{ value: 'skills' as const, label: t('tabs.skills'), icon: LayersIcon }] : []),
        { value: 'files' as const, label: t('tabs.files'), icon: FolderIcon },
        { value: 'data' as const, label: t('tabs.data'), icon: DatabaseIcon },
    ]
    const tabsBody = (
        <BrainTabPanel tab={tab}>
            {tab === 'pages' && (
                <>
                    <div className="pt-1">{proposalsRow}</div>
                    <SectionHeader label={t('everyone')} action={everyoneActions} />
                    {companyRows}
                    {showBoxes && (
                        <>
                            <SectionHeader label={t('boxes')} />
                            {boxesRows}
                        </>
                    )}
                    {publishedEnabled && (
                        <>
                            <SectionHeader label={t('sharedOutside')} />
                            {publishedRow}
                        </>
                    )}
                </>
            )}
            {tab === 'skills' && (
                <>
                    <SectionHeader label={t('skillsHint')} active={selection?.kind === 'skills'} onClick={() => onSelect({ kind: 'skills' })} action={shareSkillAction} />
                    {skillRows}
                </>
            )}
            {tab === 'files' && (
                <>
                    <SectionHeader label={t('filesHint')} active={selection?.kind === 'folder' && selection.path === ''} onClick={() => onSelect({ kind: 'folder', path: '' })} action={importAction} />
                    {fileRows}
                </>
            )}
            {tab === 'data' && (
                <>
                    <SectionHeader label={t('dataHint')} active={selection?.kind === 'database'} onClick={() => onSelect({ kind: 'database' })} />
                    {tableRows}
                </>
            )}
        </BrainTabPanel>
    )

    const closeSearch = () => {
        setQuery('')
        onSearchOpenChange(false)
    }
    const searchShown = searchOpen || query !== ''
    const searchField = (className?: string) => (
        <div className={cn('relative', className)}>
            <SearchIcon className="pointer-events-none absolute start-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
                ref={searchRef}
                value={query}
                autoFocus
                onChange={event => setQuery(event.target.value)}
                onBlur={() => !query && onSearchOpenChange(false)}
                onKeyDown={event => {
                    if (event.key !== 'Escape' || (!query && !searchOpen)) return
                    event.stopPropagation()
                    if (query) setQuery('')
                    else onSearchOpenChange(false)
                }}
                placeholder={t('search')}
                aria-label={t('searchLabel')}
                className="h-8 ps-8 text-sm max-sm:h-9"
            />
        </div>
    )

    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="space-y-2 px-2 pb-1 pt-3">
                <div className="flex items-center gap-2 ps-2">
                    <BrainIcon className="size-4 shrink-0" />
                    <span className="flex-1 text-sm font-semibold">{t('title')}</span>
                    {importAction}
                </div>
                <BrainTabBar
                    tabs={tabs}
                    value={tab}
                    onPick={next => onSelect(tabOpens[next], { keepSidebar: true })}
                    label={t('tabs.label')}
                    searchShown={searchShown}
                    search={searchField()}
                    onOpenSearch={() => onSearchOpenChange(true)}
                    onCloseSearch={closeSearch}
                />
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">{searchResults || tabsBody}</div>
        </div>
    )
}
