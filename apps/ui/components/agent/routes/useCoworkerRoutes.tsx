'use client'

import { useRoleCan } from '@/hooks/useCan'
import { updateAgentRoutesAction } from '@/app/api/_actions/agent-routes.actions'
import type { CoworkerRoutesProps } from '@/components/agent/routes/CoworkerRoutes'
import { SpaceRoutesDialog } from '@/components/connections/routes/BoxRoutesDialog'
import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { useErrorText } from '@/hooks/useErrorText'
import { useRerunCredit } from '@/hooks/useRerunCredit'
import { useWorkspaceConnections } from '@/hooks/useWorkspaceConnections'
import { trackConfigSave } from '@/lib/agents/pending-config-saves'
import { coworkerMain } from '@/lib/engine/ai-sources'
import type { EngineAgentDetail } from '@/lib/engine/types'
import { useBoardStore } from '@/stores/board.store'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import type { ModelRoute } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'

// Typing a route's sentence changes it at every key: it is saved once the typing stops.
const SAVE_DELAY_MS = 400

// The routes a coworker on Smart routing picks from: its own (a "Star" coworker with routes of its own),
// else its Box's when the Box has its own, else the workspace's. Shown while the workspace has Smart
// routing on: its switch decides for everyone. `detail` is what the engine answered for the coworker the
// caller was mounted for, `supported` whether its machine keeps routes per coworker; the dialog is the Box's own routes, to mount beside the list.
export function useCoworkerRoutes({ agentId, detail, supported, manageReason }: { agentId: string; detail: EngineAgentDetail | null; supported: boolean | undefined; manageReason?: string }): { routes: CoworkerRoutesProps | 'loading' | undefined; dialog: ReactNode } {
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
    const [own, setOwn] = useState<ModelRoute[] | null>(detail?.config.routes ?? null)
    const saved = useRef(detail?.config.routes ?? null)
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
    // The list typed but not sent yet: closing the panel sends it rather than dropping it.
    const pending = useRef<{ next: ModelRoute[] | null } | null>(null)

    const failedText = tSettings('saveFailed')
    useEffect(
        () => () => {
            clearTimeout(timer.current)
            const unsent = pending.current
            if (!unsent) return
            void trackConfigSave(agentId, updateAgentRoutesAction(agentId, unsent.next)).then(result => {
                if (!result.success) toast.error(errorText(result, failedText))
            })
        },
        // Only the coworker the panel was mounted for: its `key` mounts it again for another one.
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [agentId]
    )

    const change = (next: ModelRoute[] | null) => {
        setOwn(next)
        clearTimeout(timer.current)
        pending.current = { next }
        timer.current = setTimeout(() => {
            pending.current = null
            void trackConfigSave(agentId, updateAgentRoutesAction(agentId, next)).then(result => {
                if (result.success) {
                    saved.current = next
                    return
                }
                setOwn(saved.current)
                toast.error(errorText(result, tSettings('saveFailed')))
            })
        }, SAVE_DELAY_MS)
    }

    if (!detail || !features.modelPicker || supported === false || (!loading && !workspace.enabled)) return { routes: undefined, dialog: null }
    if (supported === undefined || loading) return { routes: 'loading', dialog: null }

    const boxRoutes = spaceId ? spaceRoutes[spaceId] : undefined
    return {
        routes: {
            connections,
            inherited: boxRoutes ?? workspace.routes,
            ownerBox: boxRoutes ? boxName : null,
            own,
            main: coworkerMain(detail, boxDefault),
            credit,
            onChange: change,
            onOpenInherited: canEditWorkspaceChain && features.aiProviders ? () => (boxRoutes ? setEditingBox(true) : openAiProviders()) : undefined,
            readOnlyReason: manageReason,
        },
        dialog: <SpaceRoutesDialog spaceId={spaceId} boxName={boxName} open={editingBox} onOpenChange={setEditingBox} />,
    }
}
