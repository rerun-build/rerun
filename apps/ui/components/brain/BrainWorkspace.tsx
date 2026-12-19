'use client'

import { renderBrainMain } from '@/components/brain/BrainMain'
import { useBrainWorkspace, type BrainRequest } from '@/components/brain/useBrainWorkspace'
import { BrainImportDialog } from '@/components/brain/BrainImportDialog'
import { BrainSidebar } from '@/components/brain/BrainSidebar'
import { BrainSidebarFrame } from '@/components/brain/BrainSidebarFrame'
import { BrainChromeContext } from '@/components/brain/BrainTopBar'
import { selectionDepth, selectionKey } from '@/components/brain/selection'
import { PanelSteps } from '@/components/ui/panel-steps'
import { Skeleton, SkeletonList } from '@/components/ui/skeleton'
import { UploadTray } from '@/components/ui/upload-tray'

// The Brain as one workspace: a sidebar holding everything the company shares with its agents, and
// whatever is selected in it, open in the main panel.
export function BrainWorkspace({ request, publishedEnabled, onRequestConsumed, onClose }: { request: BrainRequest | null; publishedEnabled: boolean; onRequestConsumed: () => void; onClose: () => void }) {
    const brain = useBrainWorkspace({ request, publishedEnabled, onRequestConsumed, onClose })
    const { t, sidebarFrame, overview, proposals, selection, tables, newPageDraft, importSpaceId, setImportSpaceId, importRun, openImport, files, pages, skills, skillsAvailable, filing, tagSuggestions, sidebarTab, select, uploads, importFiles, offline, chrome, available } = brain

    const sidebar = overview ? (
        <BrainSidebar
            pages={pages}
            skills={skills}
            skillsAvailable={skillsAvailable}
            pagesAvailable={available}
            selection={selection}
            tab={sidebarTab}
            openProposals={proposals?.length ?? (overview.available ? overview.openProposals : 0)}
            publishedEnabled={publishedEnabled}
            files={files}
            tables={tables}
            filing={filing}
            newPageDraft={selection?.kind === 'new-page' ? newPageDraft : null}
            searchRef={sidebarFrame.searchRef}
            searchOpen={sidebarFrame.searchOpen}
            onSearchOpenChange={sidebarFrame.setSearchOpen}
            onSelect={select}
            onImport={openImport}
        />
    ) : (
        <div className="space-y-3 p-3">
            <Skeleton className="h-5 w-20" />
            <Skeleton className="h-7 w-full" />
            <SkeletonList rows={8} />
        </div>
    )

    return (
        <BrainChromeContext.Provider value={chrome}>
            <div data-brain-workspace className="relative flex min-h-0 flex-1">
                {!offline && (
                    <BrainSidebarFrame frame={sidebarFrame} title={t('sidebar.title')}>
                        {sidebar}
                    </BrainSidebarFrame>
                )}

                <main className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
                    <PanelSteps stepKey={selectionKey(selection)} depth={selectionDepth(selection)}>
                        {renderBrainMain(brain)}
                    </PanelSteps>
                </main>

                <BrainImportDialog
                    key={importRun}
                    open={importSpaceId !== undefined}
                    defaultSpaceId={importSpaceId ?? null}
                    boxes={filing.boxes}
                    suggestions={tagSuggestions}
                    onOpenChange={open => !open && setImportSpaceId(undefined)}
                    onImport={(picked, tags, spaceId) => void importFiles(picked, tags, spaceId)}
                />

                <UploadTray items={uploads.items} totalProgress={uploads.totalProgress} onCancel={uploads.cancel} onRetry={uploads.retry} onDismiss={uploads.active ? uploads.cancelAll : uploads.clearFinished} />
            </div>
        </BrainChromeContext.Provider>
    )
}

