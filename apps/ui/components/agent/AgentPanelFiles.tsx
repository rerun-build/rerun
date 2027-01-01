'use client'


import { useErrorText } from '@/hooks/useErrorText'
import { deleteFileAction, renameFileAction, writeFileAction } from '@/app/api/_actions/file.actions'
import { publishFileAction, unpublishFileAction } from '@/app/api/_actions/publish.actions'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import { readFromHub } from '@/lib/reads/read-from-hub'
import { agentFileRawUrl, agentFolderZipUrl, downloadFromUrl } from '@/lib/files/raw-url'
import { entriesFromDataTransfer } from '@/lib/files/upload'
import type { PublishedFile } from '@/lib/services/types'
import { ChevronRightIcon, EyeIcon, EyeOffIcon, HomeIcon, RefreshCwIcon } from '@/lib/icons'
import { SkeletonFileGrid } from '@/components/ui/skeleton'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { FileUploadMenu } from '@/components/ui/file-upload-menu'
import { PanelSteps } from '@/components/ui/panel-steps'
import { ReadError } from '@/components/ui/read-error'
import { UploadTray } from '@/components/ui/upload-tray'
import { usePanelUploads } from '@/hooks/usePanelUploads'
import { useAgentFileNavigation } from '@/components/agent/useAgentFileNavigation'
import { FileDetail } from '@/components/files/FileDetail'
import { FileGrid } from '@/components/files/FileGrid'
import { FilesEmptyState } from '@/components/files/FilesEmptyState'
import { useSiblingFiles } from '@/components/files/useSiblingFiles'
import { ShareDialog } from '@/components/published/ShareDialog'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { openPublishedHref } from '@/lib/published/links'
import { bestEffort, reportBestEffortFailure } from '@rerun/contracts'
import { ScrollFade } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

const PUBLISHED_NOT_READ = 'published files not read'

type AgentPanelFilesProps = {
    agentId: string
    focusPath?: string | null
    onFocusConsumed?: () => void
}

export function AgentPanelFiles({ agentId, focusPath, onFocusConsumed }: AgentPanelFilesProps) {
    const t = useTranslations('agent.agentPanelFiles')
    const errorText = useErrorText()
    const publish = useWorkspaceFeature('publish')
    const [openFile, setOpenFile] = useState<{ path: string; name: string } | null>(null)
    const [dragOver, setDragOver] = useState(false)
    const [published, setPublished] = useState<PublishedFile[]>([])
    const [contentRevision, setContentRevision] = useState(0)
    const [sharingSlug, setSharingSlug] = useState<string | null>(null)

    const rawUrlFor = useCallback((filePath: string) => agentFileRawUrl(agentId, filePath), [agentId])

    const readTextHead = useCallback((filePath: string) => readFromHub('agentFileHead', agentId, filePath), [agentId])

    const readFile = useCallback((filePath: string) => readFromHub('agentFile', agentId, filePath), [agentId])

    const writeFile = useCallback((filePath: string, content: string, baseHash: string | null) => writeFileAction(agentId, filePath, content, baseHash), [agentId])

    const openFileAtPath = useCallback((filePath: string, name: string) => setOpenFile({ path: filePath, name }), [])

    const { currentPath, entries, depth, loading, busy, error, retry, showHidden, navigate, enter, goUp, goHome, setShowHidden, reload } = useAgentFileNavigation({
        agentId,
        focusPath,
        onFocusConsumed,
        onOpenFile: openFileAtPath,
    })

    const uploads = usePanelUploads({
        target: useMemo(() => ({ kind: 'agent', agentId }) as const, [agentId]),
        currentPath,
        onDirectoryChanged: reload,
    })

    // The published mark is an extra on a file: without it the folder still lists, so a failure keeps the last answer.
    const loadPublished = useCallback(async () => {
        try {
            setPublished(await readBootPartFor('agentPublished', agentId))
        } catch (err) {
            reportBestEffortFailure(err, PUBLISHED_NOT_READ)
        }
    }, [agentId])

    useEffect(() => {
        let cancelled = false
        bestEffort(
            readBootPartFor('agentPublished', agentId).then(files => !cancelled && setPublished(files)),
            PUBLISHED_NOT_READ,
        )
        return () => {
            cancelled = true
        }
    }, [agentId])

    // This panel shows the coworker's own folder: a link it published from the shared folder names
    // a path there, which can match a file here by chance.
    const ownFolderLinks = useMemo(() => published.filter(file => file.scope === 'agent'), [published])

    // Files in the CURRENT directory that are published → name → their link. Published files
    // are tracked by their full workspace path, so match the part before the last slash.
    const publishedFileByName = useMemo(() => {
        const map: Record<string, PublishedFile> = {}
        for (const f of ownFolderLinks) {
            const slash = f.path.lastIndexOf('/')
            const dir = slash === -1 ? '' : f.path.slice(0, slash)
            const name = slash === -1 ? f.path : f.path.slice(slash + 1)
            if (dir === currentPath) map[name] = f
        }
        return map
    }, [ownFolderLinks, currentPath])
    const publishedByName = useMemo(() => Object.fromEntries(Object.entries(publishedFileByName).map(([name, file]) => [name, file.url])), [publishedFileByName])

    const handlePublish = useCallback(async (name: string) => {
        const filePath = currentPath ? `${currentPath}/${name}` : name
        const result = await publishFileAction(agentId, filePath)
        if (!result.success) {
            toast.error(t('publishFailed', { name }), { description: errorText(result) })
            return
        }
        await loadPublished()
        // A new link starts with the access the workspace gives it: the share dialog is where it changes.
        if (result.slug) setSharingSlug(result.slug)
    }, [agentId, currentPath, loadPublished, t, errorText])

    const handleUnpublish = useCallback(async (name: string) => {
        const filePath = currentPath ? `${currentPath}/${name}` : name
        const target = ownFolderLinks.find(p => p.path === filePath)
        if (!target) return
        await unpublishFileAction(agentId, target.slug)
        await loadPublished()
    }, [agentId, currentPath, ownFolderLinks, loadPublished])

    const handleSelectFile = useCallback((name: string) => {
        openFileAtPath(currentPath ? `${currentPath}/${name}` : name, name)
    }, [currentPath, openFileAtPath])

    const siblings = useSiblingFiles({ entries, openName: openFile?.name, onOpen: handleSelectFile })

    const handleDownload = useCallback((name: string) => {
        downloadFromUrl(rawUrlFor(currentPath ? `${currentPath}/${name}` : name), name)
    }, [currentPath, rawUrlFor])

    const handleDownloadFolder = useCallback((name: string) => {
        downloadFromUrl(agentFolderZipUrl(agentId, currentPath ? `${currentPath}/${name}` : name), `${name}.zip`)
    }, [agentId, currentPath])

    const handleDelete = useCallback(async (name: string) => {
        const filePath = currentPath ? `${currentPath}/${name}` : name
        try {
            await deleteFileAction(agentId, filePath)
            setOpenFile(prev => (prev?.name === name ? null : prev))
            reload()
        } catch {
        }
    }, [agentId, currentPath, reload])

    const handleRename = useCallback(async (oldName: string, newName: string) => {
        const oldPath = currentPath ? `${currentPath}/${oldName}` : oldName
        const newPath = currentPath ? `${currentPath}/${newName}` : newName
        try {
            await renameFileAction(agentId, oldPath, newPath)
            reload()
        } catch {
        }
    }, [agentId, currentPath, reload])

    const handleSaved = useCallback(() => {
        setContentRevision(n => n + 1)
        reload()
    }, [reload])

    const handleDrop = useCallback(
        async (e: React.DragEvent) => {
            e.preventDefault()
            setDragOver(false)
            const entries = await entriesFromDataTransfer(e.dataTransfer)
            if (entries.length) uploads.enqueue(entries, currentPath)
        },
        [currentPath, uploads]
    )

    const handleDragOver = useCallback((e: React.DragEvent) => {
        e.preventDefault()
        setDragOver(true)
    }, [])

    const handleDragLeave = useCallback((e: React.DragEvent) => {
        e.preventDefault()
        setDragOver(false)
    }, [])

    const breadcrumbs = currentPath.split('/').filter(Boolean)

    return (
        <div className="relative flex h-full flex-col">
            <PanelSteps stepKey={openFile ? 'file' : 'list'} depth={openFile ? 1 : 0}>
                {openFile ? (
                    <FileDetail
                        name={openFile.name}
                        path={openFile.path}
                        rawUrl={rawUrlFor(openFile.path)}
                        readFile={readFile}
                        siblings={siblings}
                        onBack={() => setOpenFile(null)}
                        onDownload={() => handleDownload(openFile.name)}
                        onDelete={() => void handleDelete(openFile.name)}
                        writeFile={writeFile}
                        onSaved={handleSaved}
                        publicUrl={publishedByName[openFile.name]}
                        onPublish={publish ? () => void handlePublish(openFile.name) : undefined}
                        onUnpublish={publish ? () => void handleUnpublish(openFile.name) : undefined}
                        onShareSettings={publishedFileByName[openFile.name] ? () => setSharingSlug(publishedFileByName[openFile.name].slug) : undefined}
                        openUrl={publishedFileByName[openFile.name] ? openPublishedHref(publishedFileByName[openFile.name].slug) : undefined}
                    />
                ) : (
                    <div
                        className={`flex min-h-0 flex-1 flex-col ${dragOver ? 'ring-2 ring-inset ring-primary/50' : ''}`}
                        onDrop={handleDrop}
                        onDragOver={handleDragOver}
                        onDragLeave={handleDragLeave}
                    >
                        {dragOver && (
                            <div className="absolute inset-0 z-10 flex items-center justify-center bg-primary/5 pointer-events-none">
                                <p className="text-sm font-medium text-primary">{t('dropToUpload')}</p>
                            </div>
                        )}
                        <div className="flex items-center gap-1 px-3 pt-2 pb-1 text-xs overflow-x-auto">
                            <button onClick={goHome} className="shrink-0 p-1 rounded hover:bg-accent/50 transition-colors text-muted-foreground hover:text-foreground">
                                <HomeIcon className="size-3.5" />
                            </button>
                            {breadcrumbs.map((crumb, i) => (
                                <span key={i} className="flex items-center gap-1 shrink-0">
                                    <ChevronRightIcon className="size-3 text-muted-foreground" />
                                    <button onClick={() => navigate(breadcrumbs.slice(0, i + 1).join('/'))} className="hover:text-foreground text-muted-foreground transition-colors">
                                        {crumb}
                                    </button>
                                </span>
                            ))}
                            <div className="flex-1" />
                            <FileUploadMenu onPick={entries => uploads.enqueue(entries, currentPath)} />
                            <button
                                onClick={() => setShowHidden(v => !v)}
                                className={`shrink-0 p-1 rounded hover:bg-accent/50 transition-colors ${showHidden ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                                title={showHidden ? t('hideHidden') : t('showHidden')}
                            >
                                {showHidden ? <EyeIcon className="size-3.5" /> : <EyeOffIcon className="size-3.5" />}
                            </button>
                            <button onClick={reload} className="shrink-0 p-1 rounded hover:bg-accent/50 transition-colors text-muted-foreground hover:text-foreground">
                                <RefreshCwIcon className="size-3.5" />
                            </button>
                        </div>

                        <PanelSteps stepKey={`dir:${currentPath}`} depth={depth}>
                            <div className={`flex min-h-0 flex-1 flex-col transition-opacity duration-200 ${busy ? 'opacity-60 pointer-events-none' : ''}`}>
                                {error ? <ReadError className="m-3 w-auto" error={error} onRetry={retry} /> : null}
                                {loading ? (
                                    <ScrollFade className="min-h-0 flex-1">
                                        <SkeletonFileGrid tiles={10} />
                                    </ScrollFade>
                                ) : entries.length === 0 ? (
                                    error ? null : <FilesEmptyState
                                        description={t('emptyDescription')}
                                        onGoUp={currentPath ? goUp : undefined}
                                    />
                                ) : (
                                    <ScrollFade className="min-h-0 flex-1">
                                        <FileGrid
                                            entries={entries}
                                            currentPath={currentPath}
                                            rawUrlFor={rawUrlFor}
                                            readTextHead={readTextHead}
                                            onNavigate={enter}
                                            onSelectFile={handleSelectFile}
                                            onGoUp={goUp}
                                            onDelete={handleDelete}
                                            onRename={handleRename}
                                            onDownload={handleDownload}
                                            onDownloadFolder={handleDownloadFolder}
                                            contentRevision={contentRevision}
                                            publishedByName={publishedByName}
                                            onPublish={publish ? handlePublish : undefined}
                                            onUnpublish={publish ? handleUnpublish : undefined}
                                        />
                                    </ScrollFade>
                                )}
                            </div>
                        </PanelSteps>
                    </div>
                )}
            </PanelSteps>
            <UploadTray items={uploads.items} totalProgress={uploads.totalProgress} onCancel={uploads.cancel} onRetry={uploads.retry} onDismiss={uploads.active ? uploads.cancelAll : uploads.clearFinished} />
            <ShareDialog
                open={sharingSlug !== null}
                onOpenChange={open => !open && setSharingSlug(null)}
                slug={sharingSlug}
                initial={published.find(file => file.slug === sharingSlug) ?? null}
                onChanged={() => void loadPublished()}
                onUnpublished={() => void loadPublished()}
            />
        </div>
    )
}
