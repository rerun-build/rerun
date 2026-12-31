import type { ApproverChoice, ApproverMember } from '@/components/agent/ApproverSetting'
import type { CapabilityPreset } from '@/components/agent/capability-presets'
import type { EngineToolFamily } from '@/lib/engine/types'
import type { LucideIcon } from '@/lib/icons'

import type { WeightyCapability } from './capability-themes'

// What a capability opens once it is on: every kind is one line of the same list.
export type CapabilitySetting =
    | { kind: 'switch'; id: string; label: string; checked: boolean; pending?: boolean; onChange: (checked: boolean) => void }
    | { kind: 'sites'; id: string; sites: string[]; onChange: (sites: string[]) => void }
    | { kind: 'approver'; id: string; members: ApproverMember[]; value: ApproverChoice; stored?: { id: string; name: string } | null; onChange: (value: ApproverChoice) => void }

export type Capability = {
    id: string
    icon: LucideIcon
    label: string
    blurb: string
    // What it can spend or harm as it is set, said in place of the blurb.
    consequence?: WeightyCapability
    // What its “i” opens: a sentence, then what the coworker gets with it.
    help: string
    tools: EngineToolFamily['tools']
    on: boolean
    pending?: boolean
    // Kept by the Read only preset, but only to read.
    readsOnly?: boolean
    disabledReason?: string
    settings: CapabilitySetting[]
    onChange: (on: boolean) => void
}

export type CapabilitiesProps = {
    capabilities: Capability[]
    // `null`: something, a setting included, was moved away from every preset.
    preset: CapabilityPreset | null
    presetPending?: boolean
    disabledReason?: string
    // Why Read only is listed but not offered.
    readOnlyUnavailable?: string
    onPreset: (preset: CapabilityPreset) => void
}
