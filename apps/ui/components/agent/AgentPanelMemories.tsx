'use client'

import { clearMemoriesAction, createMemoryAction, deleteMemoryAction } from '@/app/api/_actions/agent.actions'
import { PanelDeleteButton } from '@/components/ui/panel-editor'
import { ClearMemoriesDialog } from '@/components/dialogs/ClearMemoriesDialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useActionRead } from '@/hooks/useActionRead'
import { useCanOnAgent } from '@/hooks/useBoxAccess'
import { useAgentPermissionReason } from '@/hooks/useBoxManageReason'
import { useErrorText } from '@/hooks/useErrorText'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import type { EngineMemory } from '@/lib/engine/types'
import { BrainIcon, PlusIcon, SearchIcon, Trash2Icon, XIcon } from '@/lib/icons'
import { readFromHub } from '@/lib/reads/read-from-hub'
import { EmptyState } from '@/components/ui/empty-state'
import { PanelList, PanelListHeader, PanelScroller } from '@/components/ui/panel-list'
import { PanelRow } from '@/components/ui/panel-row'
import { ReadError } from '@/components/ui/read-error'
import { SkeletonPanelRows } from '@/components/ui/skeleton'
import { MAX_MEMORY_CHARS } from '@rerun/contracts'
import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useCallback, useState } from 'react'
import { toast } from 'sonner'

type AgentPanelMemoriesProps = {
    agentId: string
}

function MemoryRow({ memory, deleteDisabledReason, onDelete }: { memory: EngineMemory; deleteDisabledReason?: string; onDelete?: () => void }) {
    const t = useTranslations('agent.agentPanelMemories')
    return (
        <PanelRow
            className="items-start gap-2"
            meta={
                <>
                    {memory.kind && (
                        <Badge size="xs" tone="neutral" glow={false} className="uppercase tracking-wider">
                            {memory.kind}
                        </Badge>
                    )}
                    {memory.status === 'dormant' && (
                        <Badge size="xs" tone="neutral" glow={false} fill="outline" className="uppercase tracking-wider">
                            {t('dormant')}
                        </Badge>
                    )}
                    {memory.strength !== undefined && <span className="text-[10px] tabular-nums text-muted-foreground">{Math.round(memory.strength * 100)}%</span>}
                    {(memory.tags ?? []).map(tag => (
                        <span key={tag} className="text-[10px] text-muted-foreground">#{tag}</span>
                    ))}
                </>
            }
            actions={
                onDelete && (
                    <TooltipDisabledReason reason={deleteDisabledReason}>
                        <PanelDeleteButton
                            label={t('delete.label')}
                            size="icon-xs"
                            disabled={!!deleteDisabledReason}
                            onClick={onDelete}
                            confirmTitle={t('delete.confirmTitle')}
                            confirmDescription={t('delete.confirmDescription')}
                            className="opacity-0 transition-opacity group-hover:opacity-100"
                        />
                    </TooltipDisabledReason>
                )
            }
        >
            <p className="whitespace-pre-wrap text-sm">{memory.content}</p>
        </PanelRow>
    )
}

export function AgentPanelMemories({ agentId }: AgentPanelMemoriesProps) {
    const boxManageReason = useAgentPermissionReason('coworkers.edit', agentId)
    const t = useTranslations('agent.agentPanelMemories')
    const errorText = useErrorText()
    const list = useActionRead(agentId, () => readBootPartFor('agentMemories', agentId))
    const reloadList = list.retry
    const [creating, setCreating] = useState(false)
    const [content, setContent] = useState('')
    const [kind, setKind] = useState('')
    const [tags, setTags] = useState('')
    const [saving, setSaving] = useState(false)

    const [query, setQuery] = useState('')
    const [recalled, setRecalled] = useState<string | null>(null)
    const recall = useActionRead(recalled === null ? null : `${agentId}:${recalled}`, () => readFromHub('memoryRecall', agentId, recalled ?? ''))
    const [confirmClear, setConfirmClear] = useState(false)
    const canManage = useCanOnAgent('coworkers.edit', agentId)
    const manageReason = canManage ? undefined : boxManageReason

    const contentLength = content.trim().length
    const tooLong = contentLength > MAX_MEMORY_CHARS

    const handleCreate = useCallback(async () => {
        if (!content.trim() || tooLong) return
        setSaving(true)
        const result = await createMemoryAction(agentId, {
            content: content.trim(),
            kind: kind.trim() || undefined,
            tags: tags.trim() ? tags.split(',').map(tag => tag.trim()).filter(Boolean) : undefined,
        })
        setSaving(false)
        if (result.success) {
            setContent('')
            setKind('')
            setTags('')
            setCreating(false)
            reloadList()
        } else {
            toast.error(errorText(result))
        }
    }, [agentId, content, kind, tags, tooLong, reloadList, errorText])

    const handleSearch = () => {
        const asked = query.trim()
        if (asked && asked === recalled) recall.retry()
        else setRecalled(asked || null)
    }

    const handleDelete = async (memoryId: string) => {
        const result = await deleteMemoryAction(agentId, memoryId)
        if (!result.success) return
        const without = (memories: EngineMemory[]) => memories.filter(m => m.id !== memoryId)
        list.update(without)
        recall.update(without)
    }

    const handleClearAll = async () => {
        setConfirmClear(false)
        const result = await clearMemoriesAction(agentId)
        if (!result.success) return void toast.error(errorText(result))
        // Off the screen at once: a read made again keeps showing the last answer until the next one.
        list.update(() => [])
        recall.update(() => [])
        setQuery('')
        setRecalled(null)
        reloadList()
    }

    const read = recalled === null ? list : recall
    const shown = read.data

    return (
        <div className="flex flex-col h-full">
            <PanelListHeader className="flex-col items-stretch gap-2">
                <div className="flex items-center gap-2">
                    <div className="relative flex-1">
                        <SearchIcon className="absolute start-2 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground" />
                        <Input
                            hideRequired
                            value={query}
                            onChange={e => setQuery(e.target.value)}
                            onKeyDown={e => e.key === 'Enter' && handleSearch()}
                            placeholder={t('recallPlaceholder')}
                            className="h-8 ps-7 text-xs"
                        />
                        {recalled !== null && (
                            <button onClick={() => { setQuery(''); setRecalled(null) }} className="absolute end-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                                <XIcon className="size-3.5" />
                            </button>
                        )}
                    </div>
                    <TooltipDisabledReason reason={manageReason}>
                        <Button size="sm" variant="outline" disabled={!canManage} onClick={() => setCreating(c => !c)}>
                            <PlusIcon className="size-3.5 me-1" /> {t('new')}
                        </Button>
                    </TooltipDisabledReason>
                    {!!list.data?.length && (
                        <TooltipDisabledReason reason={manageReason}>
                            <Button size="icon-sm" variant="destructive" disabled={!canManage} onClick={() => setConfirmClear(true)} title={t('clearAll')} aria-label={t('clearAll')}>
                                <Trash2Icon />
                            </Button>
                        </TooltipDisabledReason>
                    )}
                </div>
                {recalled !== null && (recall.loading || recall.data) && <p className="text-[11px] text-muted-foreground">{recall.loading ? t('searching') : t('recalled', { count: recall.data?.length ?? 0, query: recalled })}</p>}
            </PanelListHeader>

            {creating && canManage && (
                <div className="flex flex-col gap-2 p-3 border-b border-border bg-muted/30">
                    <Textarea value={content} onChange={e => setContent(e.target.value)} placeholder={t('form.contentPlaceholder')} aria-invalid={tooLong || undefined} className="text-xs min-h-20 max-h-80" />
                    {tooLong && <p className="text-xs text-destructive">{t('form.tooLong', { count: contentLength, max: MAX_MEMORY_CHARS })}</p>}
                    <div className="flex gap-2">
                        <Input hideRequired value={kind} onChange={e => setKind(e.target.value)} placeholder={t('form.kindPlaceholder')} className="h-8 text-xs" />
                        <Input hideRequired value={tags} onChange={e => setTags(e.target.value)} placeholder={t('form.tagsPlaceholder')} className="h-8 text-xs" />
                    </div>
                    <Button size="sm" loading={saving} onClick={handleCreate} disabled={!content.trim() || tooLong}>
                        {t('form.save')}
                    </Button>
                </div>
            )}

            {!shown && read.error ? (
                <ReadError className="m-3 w-auto" error={read.error} onRetry={read.retry} />
            ) : !shown ? (
                <SkeletonPanelRows rows={5} badge />
            ) : shown.length === 0 ? (
                <EmptyState
                    icon={BrainIcon}
                    title={recalled !== null ? t('empty.noMatches') : t('empty.title')}
                    description={recalled !== null ? undefined : t('empty.description')}
                    action={
                        recalled === null ? (
                            <TooltipDisabledReason reason={manageReason}>
                                <Button size="sm" variant="outline" disabled={!canManage} onClick={() => setCreating(true)}>
                                    <PlusIcon className="size-3.5 me-1" /> {t('empty.add')}
                                </Button>
                            </TooltipDisabledReason>
                        ) : undefined
                    }
                />
            ) : (
                <PanelScroller>
                    <PanelList>
                        {shown.map((m, i) => (
                            <MemoryRow key={m.id ?? i} memory={m} deleteDisabledReason={manageReason} onDelete={m.id ? () => handleDelete(m.id!) : undefined} />
                        ))}
                    </PanelList>
                </PanelScroller>
            )}

            <ClearMemoriesDialog open={confirmClear} onOpenChange={setConfirmClear} onConfirm={handleClearAll} />
        </div>
    )
}
