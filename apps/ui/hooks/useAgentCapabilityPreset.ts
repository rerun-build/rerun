'use client'

import { useEffect } from 'react'
import { bestEffort } from '@rerun/contracts'

import { getAgentDetailAction } from '@/app/api/_actions/agent.actions'
import { type CapabilityPreset, capabilityLockedBy, matchingPreset, switchesOf } from '@/components/agent/capability-presets'
import { useAgentPresetStore } from '@/stores/agent-preset.store'

export function useAgentCapabilityPreset(agentId: string): CapabilityPreset | null {
    const preset = useAgentPresetStore(state => state.presets[agentId])
    const setPreset = useAgentPresetStore(state => state.setPreset)
    const known = preset !== undefined
    useEffect(() => {
        if (known) return
        let live = true
        bestEffort(
            getAgentDetailAction(agentId).then(detail => live && detail && setPreset(agentId, matchingPreset(switchesOf(detail.config), capabilityLockedBy(agentId), detail.config.readOnly))),
            'coworker card preset'
        )
        return () => {
            live = false
        }
    }, [agentId, known, setPreset])
    return preset ?? null
}
