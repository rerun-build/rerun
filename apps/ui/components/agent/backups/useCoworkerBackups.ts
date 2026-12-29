'use client'

import { useRoleCan } from '@/hooks/useCan'
import { updateAgentBackupsAction } from '@/app/api/_actions/agent-backups.actions'
import type { CoworkerBackupsProps } from '@/components/agent/backups/CoworkerBackups'
import { useWorkspaceFeatures } from '@/components/workspace/workspace-features'
import { useErrorText } from '@/hooks/useErrorText'
import { useRerunCredit } from '@/hooks/useRerunCredit'
import { useWorkspaceConnections } from '@/hooks/useWorkspaceConnections'
import { trackConfigSave } from '@/lib/agents/pending-config-saves'
import { coworkerMain } from '@/lib/engine/ai-sources'
import type { BoxDefault, EngineAgentDetail } from '@/lib/engine/types'
import { useWorkspaceSettingsStore } from '@/stores/workspace-settings.store'
import { useTranslations } from 'next-intl'
import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'

// Each gesture is saved at once, one after the other: the panel's Save button is the soul's and the
// verbosity's, not this chain's. `supported` is whether its machine keeps a chain per coworker, undefined
// until it says.
export function useCoworkerBackups({ agentId, detail, supported, manageReason }: { agentId: string; detail: EngineAgentDetail | null; supported: boolean | undefined; manageReason?: string }): CoworkerBackupsProps | 'loading' | undefined {
    const t = useTranslations('agent.agentPanelSettings')
    const errorText = useErrorText()
    const features = useWorkspaceFeatures()
    const canEditWorkspaceChain = useRoleCan('ai.routing')
    const credit = useRerunCredit()
    const openAiProviders = useWorkspaceSettingsStore(state => state.openAiProviders)
    const { connections, boxDefault, backups: workspace, loading, refresh } = useWorkspaceConnections()
    const [own, setOwn] = useState<BoxDefault[] | null>(detail?.config.backups ?? null)
    const saved = useRef(detail?.config.backups ?? null)
    const queue = useRef<Promise<unknown>>(Promise.resolve())
    const latest = useRef(0)

    const read = detail !== null
    // The workspace chain may have moved since the store loaded it, from AI providers or the chat.
    useEffect(() => {
        if (read) void refresh()
    }, [read, refresh])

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

    if (!detail || !features.modelPicker || supported === false) return undefined
    if (supported === undefined || loading) return 'loading'

    return {
        connections,
        workspace,
        own,
        main: coworkerMain(detail, boxDefault),
        credit,
        onChange: change,
        onOpenWorkspaceChain: canEditWorkspaceChain && features.aiProviders ? () => openAiProviders() : undefined,
        readOnlyReason: manageReason,
    }
}
