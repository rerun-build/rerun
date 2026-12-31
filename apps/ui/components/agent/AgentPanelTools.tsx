'use client'

import type { AgentCapabilities } from '@/app/api/_actions/capabilities.actions'
import { CapabilitiesGrouped } from '@/components/agent/capabilities/CapabilitiesGrouped'
import { type CapabilitiesState, useCapabilities } from '@/components/agent/capabilities/useCapabilities'
import { useCapabilityList } from '@/components/agent/capabilities/useCapabilityList'
import { ReadError } from '@/components/ui/read-error'
import { SkeletonPanelRows } from '@/components/ui/skeleton'
import { useAgentPresetStore } from '@/stores/agent-preset.store'
import { useEffect } from 'react'

export function AgentPanelTools({ agentId }: { agentId: string }) {
    const { data, error, retry, pending, save } = useCapabilities(agentId)
    if (data) return <LoadedCapabilities agentId={agentId} data={data} pending={pending} save={save} />
    if (error) return <ReadError error={error} onRetry={retry} className="m-3 w-auto" />
    return <SkeletonPanelRows leading rows={8} />
}

type LoadedCapabilitiesProps = Pick<CapabilitiesState, 'pending' | 'save'> & { agentId: string; data: AgentCapabilities }

function LoadedCapabilities({ agentId, data, pending, save }: LoadedCapabilitiesProps) {
    const list = useCapabilityList(agentId, data, { pending, save })
    const publishPreset = useAgentPresetStore(state => state.setPreset)
    useEffect(() => publishPreset(agentId, list.preset), [agentId, list.preset, publishPreset])
    return <CapabilitiesGrouped {...list} />
}
