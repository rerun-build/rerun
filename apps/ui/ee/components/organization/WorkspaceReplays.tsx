'use client'

import { useTranslations } from 'next-intl'
import { useState } from 'react'
import { toast } from 'sonner'

import { ReadError } from '@/components/ui/read-error'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { loadWorkspaceReplaysAction, saveWorkspaceReplaysAction } from '@/ee/actions/organization-replays.actions'
import { useActionRead } from '@/hooks/useActionRead'
import { RefusalError, useErrorText } from '@/hooks/useErrorText'

import { Section } from './parts'

// Whether Rerun records the screen of this workspace's sessions. Its events and errors go out either way.
export function WorkspaceReplays({ workspaceId, blockReason }: { workspaceId: number; blockReason?: string }) {
    const t = useTranslations('organization.replays')
    const errorText = useErrorText()
    const [saving, setSaving] = useState(false)
    const read = useActionRead(String(workspaceId), async () => {
        const result = await loadWorkspaceReplaysAction(workspaceId)
        if (!result.ok) throw new RefusalError(result)
        return result.replays
    })

    async function change(on: boolean) {
        setSaving(true)
        read.update(() => on)
        const result = await saveWorkspaceReplaysAction(workspaceId, on)
        setSaving(false)
        if (result.ok) return
        read.update(() => !on)
        toast.error(errorText(result))
    }

    return (
        <Section title={t('title')}>
            {read.data === undefined ? (
                <div className="pt-4">{read.error ? <ReadError error={read.error} onRetry={read.retry} /> : <Skeleton className="h-6 w-full rounded-md" />}</div>
            ) : (
                <div className="flex items-center justify-between gap-6 pt-4">
                    <p className="min-w-0 text-sm font-medium">{t('label')}</p>
                    <TooltipDisabledReason reason={blockReason}>
                        <Switch aria-label={t('label')} checked={read.data} disabled={!!blockReason || saving} onCheckedChange={change} />
                    </TooltipDisabledReason>
                </div>
            )}
        </Section>
    )
}
