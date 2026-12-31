'use client'

import { useEffect } from 'react'
import { bestEffort } from '@rerun/contracts'

import { type CapabilityPreset, capabilityLockedBy, matchingPreset, switchesOf } from '@/components/agent/capability-presets'
import { useWorkspaceFeature } from '@/components/workspace/workspace-features'
import { readBootPartFor } from '@/lib/boot/read-boot-part'
import { useAgentPresetStore } from '@/stores/agent-preset.store'

export function useAgentCapabilityPreset(agentId: string): CapabilityPreset | null {
    const preset = useAgentPresetStore(state => state.presets[agentId])
    const setPreset = useAgentPresetStore(state => state.setPreset)
    const credits = useWorkspaceFeature('credits')
    const known = preset !== undefined
    useEffect(() => {
        if (known) return
        let live = true
        bestEffort(
            readBootPartFor('agentDetail', agentId).then(detail => live && detail && setPreset(agentId, matchingPreset(switchesOf(detail.config).filter(({ family }) => credits || family !== 'paidData'), capabilityLockedBy(agentId), detail.config))),
            'coworker card preset'
        )
        return () => {
            live = false
        }
    }, [agentId, credits, known, setPreset])
    return preset ?? null
}
