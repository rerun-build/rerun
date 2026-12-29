'use client'

import { useRoleCan } from '@/hooks/useCan'
import { updateAgentBackupsAction } from '@/app/api/_actions/agent-backups.actions'
import { CoworkerBackups } from '@/components/agent/backups/CoworkerBackups'
import { Skeleton } from '@/components/ui/skeleton'
import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { useErrorText } from '@/hooks/useErrorText'
import { useRerunCredit } from '@/hooks/useRerunCredit'
import { useWorkspaceConnections } from '@/hooks/useWorkspaceConnections'
import { trackConfigSave } from '@/lib/agents/pending-config-saves'
import { effectiveDefault } from '@/lib/engine/ai-sources'
import type { BoxDefault, EngineAgentDetail } from '@/lib/engine/types'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

type CoworkerBackupsSectionProps = {
    agentId: string
    detail: EngineAgentDetail
    // Whether its machine keeps a chain per coworker, undefined until it says.
    supported: boolean | undefined
    manageReason?: string
}

// Each gesture is saved at once, one after the other: the panel's Save button is the soul's and the
// verbosity's, not this chain's.
export function CoworkerBackupsSection({ agentId, detail, supported, manageReason }: CoworkerBackupsSectionProps) {
    const t = useTranslations('agent.agentPanelSettings')
    const errorText = useErrorText()
    const features = useWorkspaceFeatures()
    const canEditWorkspaceChain = useRoleCan('ai.routing')
    const credit = useRerunCredit()
    const openAiProviders = useWorkspaceSettingsStore(state => state.openAiProviders)
    const { connections, boxDefault, backups: workspace, loading, refresh } = useWorkspaceConnections()
    const [own, setOwn] = useState<BoxDefault[] | null>(detail.config.backups)
    const saved = useRef(detail.config.backups)
    const queue = useRef<Promise<unknown>>(Promise.resolve())
    const latest = useRef(0)

    // The workspace chain may have moved since the store loaded it, from AI providers or the chat.
    useEffect(() => {
        void refresh()
    }, [refresh])

    const change = (next: BoxDefault[] | null) => {
        setOwn(next)
        const ticket = ++latest.current
        queue.current = queue.current.then(async () => {
            const result = await updateAgentBackupsAction(agentId, next)
            if (result.success) {
                saved.current = next
                return
            }
            // A later gesture still on its way carries the chain to show: only the last one rolls back.
            if (ticket === latest.current) setOwn(saved.current)
            toast.error(errorText(result, t('saveFailed')))
        })
        void trackConfigSave(agentId, queue.current)
    }

    if (!features.modelPicker || supported === false) return null
    if (supported === undefined || loading) {
        return (
            <div className="flex flex-col gap-3">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
            </div>
        )
    }

    const main = detail.resolvedConnectionId && detail.resolvedModel ? { connectionId: detail.resolvedConnectionId, model: detail.resolvedModel } : effectiveDefault(boxDefault)
    return (
        <CoworkerBackups
            connections={connections}
            workspace={workspace}
            own={own}
            main={main}
            credit={credit}
            onChange={change}
            onOpenWorkspaceChain={canEditWorkspaceChain && features.aiProviders ? () => openAiProviders() : undefined}
            readOnlyReason={manageReason}
        />
    )
}
