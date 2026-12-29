'use client'

import { useRoleCan } from '@/hooks/useCan'
import { getAgentRoutesSupportAction, updateAgentRoutesAction } from '@/app/api/_actions/agent-routes.actions'
import { SpaceRoutesDialog } from '@/components/connections/routes/BoxRoutesDialog'
import { RoutesTree } from '@/components/connections/routes/RoutesTree'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { useErrorText } from '@/hooks/useErrorText'
import { useRerunCredit } from '@/hooks/useRerunCredit'
import { useWorkspaceConnections } from '@/hooks/useWorkspaceConnections'
import { effectiveDefault } from '@/lib/engine/ai-sources'
import type { EngineAgentDetail } from '@/lib/engine/types'
import { ChevronRightIcon } from '@/lib/icons'
import { useBoardStore } from '@/stores/board.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { MAX_MODEL_ROUTES, type ModelRoute } from '@rerun/contracts'
import { Badge } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

// Typing a route's sentence changes it at every key: it is saved once the typing stops.
const SAVE_DELAY_MS = 400

type CoworkerRoutesSectionProps = {
    agentId: string
    detail: EngineAgentDetail
    manageReason?: string
}

// The routes a coworker on Smart routing picks from: its own (a "Star" coworker with routes of its own),
// else its Box's when the Box has its own, else the workspace's. Shown while the workspace has Smart
// routing on: its switch decides for everyone.
export function CoworkerRoutesSection({ agentId, detail, manageReason }: CoworkerRoutesSectionProps) {
    const t = useTranslations('agent.coworkerRoutes')
    const tSettings = useTranslations('agent.agentPanelSettings')
    const errorText = useErrorText()
    const features = useWorkspaceFeatures()
    const canEditWorkspaceChain = useRoleCan('ai.routing')
    const credit = useRerunCredit()
    const openAiProviders = useWorkspaceSettingsStore(state => state.openAiProviders)
    const { connections, boxDefault, routes: workspace, spaceRoutes, loading } = useWorkspaceConnections()
    const tBoard = useTranslations('builder.contextMenu')
    const spaceId = useBoardStore(state => state.agents.find(agent => agent.id === agentId)?.spaceId ?? null)
    const boxName = useBoardStore(state => state.spaces.find(space => space.id === spaceId)?.name) || tBoard('untitledBox')
    const [editingBox, setEditingBox] = useState(false)
    const [supported, setSupported] = useState<{ agentId: string; value: boolean } | null>(null)
    const [own, setOwn] = useState<ModelRoute[] | null>(detail.config.routes ?? null)
    const [openId, setOpenId] = useState<string | null>(null)
    const saved = useRef(detail.config.routes ?? null)
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    // The list typed but not sent yet: closing the panel sends it rather than dropping it.
    const pending = useRef<{ next: ModelRoute[] | null } | null>(null)

    useEffect(() => {
        let current = true
        void getAgentRoutesSupportAction(agentId).then(value => {
            if (current) setSupported({ agentId, value })
        })
        return () => {
            current = false
        }
    }, [agentId])

    const failedText = tSettings('saveFailed')
    useEffect(
        () => () => {
            clearTimeout(timer.current)
            const unsent = pending.current
            if (!unsent) return
            void updateAgentRoutesAction(agentId, unsent.next).then(result => {
                if (!result.success) toast.error(errorText(result, failedText))
            })
        },
        // Only the coworker the section was mounted for: its `key` mounts it again for another one.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [agentId]
    )

    const change = (next: ModelRoute[] | null) => {
        setOwn(next)
        clearTimeout(timer.current)
        pending.current = { next }
        timer.current = setTimeout(() => {
            pending.current = null
            void updateAgentRoutesAction(agentId, next).then(result => {
                if (result.success) {
                    saved.current = next
                    return
                }
                setOwn(saved.current)
                toast.error(errorText(result, tSettings('saveFailed')))
            })
        }, SAVE_DELAY_MS)
    }

    if (!features.modelPicker || supported?.value === false || (!loading && !workspace.enabled)) return null
    if (supported?.agentId !== agentId || loading) {
        return (
            <div className="flex flex-col gap-3">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-9 w-full" />
            </div>
        )
    }

    const follows = own === null
    const boxRoutes = spaceId ? spaceRoutes[spaceId] : undefined
    const inherited = boxRoutes ?? workspace.routes
    const list = own ?? inherited
    const fallback = detail.resolvedConnectionId && detail.resolvedModel ? { connectionId: detail.resolvedConnectionId, model: detail.resolvedModel } : effectiveDefault(boxDefault)
    const readOnlyReason = manageReason ?? (follows ? t('followsReason') : undefined)
    const addDisabledReason = readOnlyReason ?? (list.length >= MAX_MODEL_ROUTES ? t('full', { max: MAX_MODEL_ROUTES }) : undefined)

    return (
        <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
                <h3 className="truncate text-sm font-medium text-muted-foreground">{t('title')}</h3>
                <Badge size="xs" tone={follows ? 'neutral' : 'brand'}>
                    {!follows ? t('ownRoutes') : boxRoutes ? t('boxRoutes', { box: boxName }) : t('workspaceRoutes')}
                </Badge>
            </div>
            <RoutesTree routes={list} connections={connections} current={fallback} credit={credit} onChange={change} readOnlyReason={readOnlyReason} openId={openId} onOpen={setOpenId} addDisabledReason={addDisabledReason} />
            <div className="flex flex-wrap items-center gap-2">
                {follows ? (
                    <>
                        <TooltipDisabledReason reason={manageReason}>
                            <Button size="xs" variant="secondary" disabled={!!manageReason} onClick={() => change(inherited)}>
                                {t('customize')}
                            </Button>
                        </TooltipDisabledReason>
                        {canEditWorkspaceChain && features.aiProviders && (
                            <Button variant="link" size="xs" className="px-0" onClick={() => (boxRoutes ? setEditingBox(true) : openAiProviders())}>
                                {boxRoutes ? t('editBox', { box: boxName }) : t('editWorkspace')}
                                <ChevronRightIcon className="size-3" />
                            </Button>
                        )}
                    </>
                ) : (
                    <TooltipDisabledReason reason={manageReason}>
                        <Button size="xs" variant="ghost" disabled={!!manageReason} onClick={() => change(null)}>
                            {boxRoutes ? t('resetToBox', { box: boxName }) : t('reset')}
                        </Button>
                    </TooltipDisabledReason>
                )}
            </div>
            <SpaceRoutesDialog spaceId={spaceId} boxName={boxName} open={editingBox} onOpenChange={setEditingBox} />
        </section>
    )
}
