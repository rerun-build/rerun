'use client'

import type { WorkspaceAccessPreset, WorkspaceFeatures } from '@rerun/contracts'
import { CoworkerFace } from '@rerun/ui/inbox'
import { BuddyLooksProvider, type BuddyLook } from '@rerun/ui/iso-grid'
import type { CSSProperties, ReactNode } from 'react'

import { presetOf } from './features'

const FRONT = { id: 'access-front', color: '#2b9bf4' }
const RECALL = { id: 'access-recall', color: '#e935c1' }
const REVIEWS = { id: 'access-reviews', color: '#00b862' }

// The more a client may do, the more of the team stands on its band.
export const CREW: Record<WorkspaceAccessPreset, { id: string; color: string }[]> = { useOnly: [FRONT], standard: [FRONT, RECALL], full: [FRONT, RECALL, REVIEWS] }

const LOOKS: ReadonlyMap<string, BuddyLook> = new Map([FRONT, RECALL, REVIEWS].map(({ id, color }) => [id, { color }]))

export const CrewLooks = ({ children }: { children: ReactNode }) => <BuddyLooksProvider looks={LOOKS}>{children}</BuddyLooksProvider>

const leadOf = (preset: WorkspaceAccessPreset) => CREW[preset][CREW[preset].length - 1]

export const bandOf = (preset: WorkspaceAccessPreset): CSSProperties => ({ background: `color-mix(in oklab, ${leadOf(preset).color} 14%, var(--muted))` })

// The mark of a profile: the coworker of the starting point it is on, Standard's for a mix of its own.
export function CrewTile({ features }: { features: WorkspaceFeatures }) {
    const preset = presetOf(features) ?? 'standard'
    return (
        <span aria-hidden className="flex h-11 w-14 shrink-0 items-end justify-center overflow-hidden rounded-lg max-sm:hidden" style={bandOf(preset)}>
            <span className="translate-y-1.5">
                <CoworkerFace agentId={leadOf(preset).id} size={36} />
            </span>
        </span>
    )
}
