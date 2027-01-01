'use client'

import { track } from '@rerun/analytics/client'
import type { AiLevelInput, AiProfile, OpenRouterModel } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'

import { createAiProfileAction, createModelKeyAction, updateAiProfileAction } from '@/ee/actions/organization-ai-profiles.actions'
import type { AiModelsPage } from '@/ee/services/organization-ai-profiles.service'

import { AiProfileDialog } from '../models/AiProfileDialog'
import { useConsoleChange } from '../useConsoleChange'

// The organization's AI profiles, made and changed without leaving the client being filled in.
export function useProfileEditor({ data, reload }: { data: AiModelsPage; reload: () => Promise<void> }, openRouterModels: OpenRouterModel[], onCreated: (profile: AiProfile) => void) {
    const t = useTranslations('organization.newClient.profile')
    const { submit } = useConsoleChange(reload)
    const [editing, setEditing] = useState<AiProfile | null>(null)
    const [open, setOpen] = useState(false)

    const save = async (input: { name: string; levels: AiLevelInput[] }) => {
        const result = await submit(() => (editing ? updateAiProfileAction(editing.id, input) : createAiProfileAction(input)))
        if (!result.ok) return result
        if (editing) track('client_profile_saved', { kind: 'ai' })
        else {
            track('white_label_model_preset_created', { from: 'client_form' })
            onCreated(result.profile)
        }
        toast.success(t(editing ? 'saved' : 'created', { name: result.profile.name }))
        return result
    }
    const edit = (profile: AiProfile | null) => {
        setEditing(profile)
        setOpen(true)
    }

    return {
        create: () => {
            track('white_label_ai_profile_new_clicked', { surface: 'new_client' })
            edit(null)
        },
        edit,
        dialog: <AiProfileDialog open={open} profile={editing} keys={data.keys} openRouterModels={openRouterModels} fromClient onOpenChange={setOpen} onSave={save} onAddKey={input => submit(() => createModelKeyAction(input))} />,
    }
}
