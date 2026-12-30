'use client'

import type { BrainWorkspaceState } from '@/components/brain/useBrainWorkspace'
import { BrainBoxView } from '@/components/brain/BrainBoxView'
import { BrainFileView, BrainFolderView } from '@/components/brain/BrainFiles'
import { BrainNewPage } from '@/components/brain/BrainNewPage'
import { BrainPage } from '@/components/brain/BrainPage'
import { BrainPageHistory } from '@/components/brain/BrainPageHistory'
import { PageColumn } from '@/components/brain/BrainPageParts'
import { BrainProposalsPanel } from '@/components/brain/BrainProposalsPanel'
import { BrainPublishedView } from '@/components/brain/BrainPublishedView'
import { BrainSeedForm } from '@/components/brain/BrainSeedForm'
import { BrainSkillsPanel } from '@/components/brain/BrainSkillsPanel'
import { BrainTopBar } from '@/components/brain/BrainTopBar'
import { SharedDataPanel } from '@/components/data/SharedDataPanel'
import { Button } from '@/components/ui/button'
import { EmptyState } from '@/components/ui/empty-state'
import { ReadError } from '@/components/ui/read-error'
import { Skeleton } from '@/components/ui/skeleton'
import { humanizeTableName } from '@rerun/contracts'
import { BrainIcon, DatabaseIcon, RefreshCwIcon, TableIcon } from '@/lib/icons'

function PageSkeleton() {
    return (
        <>
            <div className="flex h-12 shrink-0 items-center px-4">
                <Skeleton className="h-3 w-40" />
            </div>
            <PageColumn>
                <Skeleton className="mb-4 size-12 rounded-xl" />
                <Skeleton className="h-8 w-1/2" />
                <div className="mt-6 space-y-2">
                    <Skeleton className="h-3 w-1/3" />
                    <Skeleton className="h-3 w-1/4" />
                </div>
                <div className="mt-10 space-y-3">
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-3 w-5/6" />
                    <Skeleton className="h-3 w-2/3" />
                </div>
            </PageColumn>
        </>
    )
}

// What the main panel of the Brain shows for what is open. A function, not a component: the panel's
// steps key on what it returns, as when it was written inline.
export function renderBrainMain(brain: BrainWorkspaceState) {
    const { t, sharedTablesEmpty, overview, proposals, proposalsError, reloadProposals, selection, setSelection, pageState, dataFocus, setDataFocus, tables, tablesError, retryTables, seeding, setSeeding, newPageDraft, setNewPageDraft, openImport, selectionRef, files, pages, skills, audienceAvailable, accessMembers, titles, filing, tagSuggestions, reloadOverview, loadPage, select, loadWorkspace, changeSkills, filedFiles, upload, openPage, openFile, savedPage, createdPage, deletePage, restore, tableDropped, proposalDecided, offline, available, noPagesYet } = brain

    if (!overview) return <PageSkeleton />
    const tablesUnread = tablesError && !tables?.length ? <ReadError error={tablesError} title={t('workspace.databaseUnavailable')} description={tablesError} onRetry={retryTables} className="m-4 w-auto" /> : null

    if (offline) {
        return (
            <>
                <BrainTopBar crumbs={[{ label: t('crumbs.brain'), icon: BrainIcon }]} />
                {offline === 'no_machine' ? (
                    <EmptyState
                        icon={BrainIcon}
                        title={t('workspace.noMachineTitle')}
                        description={t('workspace.noMachineDescription')}
                    />
                ) : (
                    <EmptyState
                        icon={BrainIcon}
                        title={t('workspace.unreachableTitle')}
                        description={t('workspace.unreachableDescription')}
                        action={
                            <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                    void files.refresh('')
                                    void loadWorkspace().then(next => {
                                        const current = selectionRef.current
                                        if (next.available && current?.kind === 'page') void loadPage(current.slug)
                                    })
                                }}
                            >
                                <RefreshCwIcon className="size-3.5" /> {t('workspace.retry')}
                            </Button>
                        }
                    />
                )}
            </>
        )
    }

    if (!selection) {
        if (noPagesYet) {
            return (
                <>
                    <BrainTopBar crumbs={[{ label: t('crumbs.company') }]} />
                    <EmptyState
                        icon={BrainIcon}
                        title={seeding ? t('workspace.seedingTitle') : t('workspace.emptyTitle')}
                        description={
                            seeding ? t('workspace.seedingDescription') : t('workspace.emptyDescription')
                        }
                        action={
                            seeding ? (
                                <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() =>
                                        void reloadOverview().then(next => {
                                            if (next.available && next.pages[0]) select({ kind: 'page', slug: next.pages[0].slug })
                                        })
                                    }
                                >
                                    <RefreshCwIcon className="size-3.5" /> {t('workspace.refresh')}
                                </Button>
                            ) : (
                                <div className="flex flex-col items-center gap-3">
                                    <BrainSeedForm onStarted={() => setSeeding(true)} />
                                    <Button size="sm" variant="ghost" onClick={() => select({ kind: 'new-page' })}>
                                        {t('workspace.writeYourself')}
                                    </Button>
                                </div>
                            )
                        }
                    />
                </>
            )
        }
        return <BrainTopBar crumbs={[{ label: t('crumbs.brain'), icon: BrainIcon }]} />
    }

    switch (selection.kind) {
        case 'page': {
            if (pageState?.slug === selection.slug && !pageState.detail && pageState.error) {
                return (
                    <>
                        <BrainTopBar crumbs={[{ label: t('crumbs.pages') }, { label: selection.slug }]} />
                        <ReadError error={pageState.error} onRetry={() => void loadPage(selection.slug)} className="m-3 w-auto" />
                    </>
                )
            }
            if (pageState?.slug !== selection.slug || (!pageState.detail && !pageState.missing)) return <PageSkeleton />
            if (!pageState.detail) {
                return (
                    <>
                        <BrainTopBar crumbs={[{ label: t('crumbs.pages') }, { label: selection.slug }]} />
                        <EmptyState icon={BrainIcon} title={t('workspace.missingPageTitle', { slug: selection.slug })} description={t('workspace.missingPageDescription')} />
                    </>
                )
            }
            const detail = pageState.detail
            return (
                <BrainPage
                    key={`${detail.page.slug}:${pageState.version}`}
                    detail={detail}
                    pages={pages}
                    titles={titles}
                    files={files.knownFiles}
                    proposal={proposals?.find(proposal => proposal.slug === detail.page.slug && proposal.mode === 'edit') ?? null}
                    filing={filing}
                    accessMembers={accessMembers}
                    tagSuggestions={tagSuggestions}
                    onOpenPage={openPage}
                    onOpenFile={openFile}
                    onReviewProposals={() => select({ kind: 'proposals' })}
                    onSaved={savedPage}
                    onHistory={() => setSelection({ kind: 'history', slug: detail.page.slug })}
                    onDelete={() => deletePage(detail.page.slug)}
                />
            )
        }
        case 'history': {
            const detail = pageState?.slug === selection.slug ? pageState.detail : null
            if (!detail) return <PageSkeleton />
            return (
                <BrainPageHistory
                    page={detail.page}
                    revisions={detail.revisions}
                    titles={titles}
                    onBack={() => setSelection({ kind: 'page', slug: selection.slug })}
                    onOpenPage={openPage}
                    onOpenFile={openFile}
                    onRestore={revisionId => restore(selection.slug, revisionId)}
                />
            )
        }
        case 'new-page':
            return newPageDraft && <BrainNewPage draft={newPageDraft} boxes={filing.boxes} onDraftChange={setNewPageDraft} pages={pages} titles={titles} files={files.knownFiles} onOpenPage={openPage} onOpenFile={openFile} onCreated={createdPage} />
        case 'proposals':
            return <BrainProposalsPanel proposals={available ? proposals : []} error={proposalsError} onRetry={() => void reloadProposals()} onDecided={proposalDecided} onOpenPage={openPage} />
        case 'published':
            return <BrainPublishedView />
        case 'folder':
            return <BrainFolderView path={selection.path} files={files} onSelect={select} onUpload={upload} filing={filing} tagSuggestions={tagSuggestions} onFiled={filedFiles} />
        case 'file':
            return <BrainFileView path={selection.path} files={files} onSelect={select} filing={filing} tagSuggestions={tagSuggestions} onFiled={filedFiles} />
        case 'box':
            return <BrainBoxView spaceId={selection.spaceId} pages={pages} filing={filing} onSelect={select} onImport={openImport} />
        case 'skills':
        case 'skill':
        case 'skill-history':
        case 'new-skill':
        case 'share-skill':
            return (
                <BrainSkillsPanel
                    selection={selection}
                    skills={skills}
                    filing={filing}
                    audienceAvailable={audienceAvailable}
                    editorsAvailable={overview?.available === true && overview.editorsAvailable}
                    historyAvailable={overview?.available === true && overview.historyAvailable}
                    onSkillsChange={changeSkills}
                    onSelect={select}
                    onNavigate={setSelection}
                />
            )
        case 'database':
            if (!tables || tables.length > 0) return <PageSkeleton />
            return (
                <>
                    <BrainTopBar crumbs={[{ label: t('crumbs.database'), icon: DatabaseIcon }]} />
                    {tablesUnread ?? <EmptyState icon={DatabaseIcon} title={sharedTablesEmpty.title} description={sharedTablesEmpty.description} />}
                </>
            )
        case 'table': {
            const name = selection.name
            const crumbs = [
                { label: t('crumbs.database'), icon: DatabaseIcon },
                { label: humanizeTableName(name), icon: TableIcon },
            ]
            if (tablesUnread) {
                return (
                    <>
                        <BrainTopBar crumbs={crumbs} />
                        {tablesUnread}
                    </>
                )
            }
            if (tables && !tables.some(table => table.name === name)) {
                return (
                    <>
                        <BrainTopBar crumbs={crumbs} />
                        <EmptyState icon={TableIcon} title={t('workspace.missingTableTitle', { name })} description={t('workspace.missingTableDescription')} />
                    </>
                )
            }
            return (
                <>
                    <BrainTopBar crumbs={crumbs} />
                    <div className="flex min-h-0 flex-1 flex-col border-t border-border">
                        <SharedDataPanel
                            key={name}
                            table={name}
                            initial={dataFocus?.table === name ? dataFocus : null}
                            onInitialConsumed={() => setDataFocus(null)}
                            onTableDropped={() => void tableDropped(name)}
                        />
                    </div>
                </>
            )
        }
    }
}
