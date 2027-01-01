import type { AccessProfile, WorkspaceFeatures } from '@rerun/contracts'
import { useState } from 'react'

import { useErrorText } from '@/hooks/useErrorText'

import type { ConsoleResult } from '../types'
import { sameFeatures } from './features'

type Save = (profile: AccessProfile, features: WorkspaceFeatures) => Promise<ConsoleResult>

const movedFrom = (saved: WorkspaceFeatures, features: WorkspaceFeatures): Partial<WorkspaceFeatures> => Object.fromEntries(Object.entries(features).filter(([part, value]) => value !== saved[part as keyof WorkspaceFeatures]))

// The switches moved and not saved yet, by profile: going to another profile keeps them, and one bar saves them all.
// Only what moved is kept: a switch changed elsewhere in the meantime stays as it was changed.
export function useDrafts(profiles: AccessProfile[], onSave: Save) {
    const errorText = useErrorText()
    const [drafts, setDrafts] = useState<Record<string, Partial<WorkspaceFeatures>>>({})
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const of = ({ id, settings }: AccessProfile): WorkspaceFeatures => ({ ...settings.features, ...drafts[id] })
    const changed = profiles.filter(profile => !sameFeatures(of(profile), profile.settings.features))

    // One changed again while it was being saved stays a draft.
    const forget = (id: string, saved: Partial<WorkspaceFeatures>) =>
        setDrafts(current => (current[id] === saved ? Object.fromEntries(Object.entries(current).filter(([other]) => other !== id)) : current))

    const save = async () => {
        setSaving(true)
        setError(null)
        for (const profile of changed) {
            const draft = drafts[profile.id]
            const result = await onSave(profile, of(profile))
            if (!result.ok) {
                setError(errorText(result))
                break
            }
            forget(profile.id, draft)
        }
        setSaving(false)
    }

    return {
        of,
        set: ({ id, settings }: AccessProfile, features: WorkspaceFeatures) => setDrafts(current => ({ ...current, [id]: movedFrom(settings.features, features) })),
        dirty: changed.length > 0,
        saving,
        error,
        save,
        discard: () => {
            setDrafts({})
            setError(null)
        },
    }
}

export type Drafts = ReturnType<typeof useDrafts>
