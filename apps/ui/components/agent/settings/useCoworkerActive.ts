'use client'

import { activateAgentAction, deactivateAgentAction } from '@/app/api/_actions/agent.actions'
import type { AgentSettingsProps } from '@/components/agent/settings/types'
import { useEntitlements } from '@/hooks/useEntitlements'
import { useErrorText } from '@/hooks/useErrorText'
import { canSwitchBackOnReason, type IsoAgent } from '@/lib/board/types'
import { useBoardStore } from '@/stores/board.store'
import { agentKindPolicy } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'

// On or off by hand. Switching back on needs a free slot, the same rule as the overlay of a coworker
// the plan switched off.
export function useCoworkerActive(agent: IsoAgent, manageReason: string | undefined): AgentSettingsProps['active'] {
    const t = useTranslations('agent.agentPanelSettings.active')
    const errorText = useErrorText()
    const { noFreeAgentSlot } = useEntitlements()
    const localActivateAgent = useBoardStore(s => s._localActivateAgent)
    const localDeactivateAgent = useBoardStore(s => s._localDeactivateAgent)
    const [busy, setBusy] = useState(false)
    const on = !agent.disabledAt

    const toggle = async (next: boolean) => {
        setBusy(true)
        const res = next ? await activateAgentAction(agent.id) : await deactivateAgentAction(agent.id)
        setBusy(false)
        if (!res.ok) {
            toast.error(next ? t('switchOnFailed') : t('switchOffFailed'), { description: errorText(res) })
            return
        }
        if (next) localActivateAgent(agent.id)
        else localDeactivateAgent(agent.id)
        toast.success(next ? t('switchedOn', { name: agent.name }) : t('switchedOff', { name: agent.name }))
    }

    if (!agentKindPolicy(agent.kind ?? 'coworker').onBoard || !canSwitchBackOnReason(agent.disabledReason)) return undefined
    return { on, busy, disabledReason: manageReason ?? (!on && noFreeAgentSlot ? t('noFreeSlot') : undefined), onChange: next => void toggle(next) }
}
