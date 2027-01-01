'use client'

import type { OrganizationAiData as OrganizationAiDataValue } from '@rerun/contracts'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { OrganizationAiData } from '@/components/settings/ai-data/AiDataPanel'
import { ReadError } from '@/components/ui/read-error'
import { Skeleton } from '@/components/ui/skeleton'
import { loadOrganizationAiDataAction, saveOrganizationAiDataAction } from '@/ee/actions/organization-ai-data.actions'
import { useActionRead } from '@/hooks/useActionRead'
import { RefusalError, useErrorText } from '@/hooks/useErrorText'

function AiDataSkeleton() {
    return (
        <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-3">
                {[0, 1, 2].map(card => (
                    <Skeleton key={card} className="h-32 rounded-lg" />
                ))}
            </div>
            {[0, 1, 2].map(row => (
                <Skeleton key={row} className="h-16 rounded-lg" />
            ))}
        </div>
    )
}

// The route and the features every workspace of the organization starts from. Each choice is saved as
// it is made, and put back if it is refused. It holds titled lists of its own: its name reads one level above them.
export function OrganizationAiDataSection({ blockReason }: { blockReason?: string }) {
    const t = useTranslations('organization.aiData')
    const errorText = useErrorText()
    const read = useActionRead('organization', async () => {
        const result = await loadOrganizationAiDataAction()
        if (!result.ok) throw new RefusalError(result)
        return result.aiData
    })

    async function change(next: OrganizationAiDataValue) {
        const previous = read.data
        read.update(() => next)
        const result = await saveOrganizationAiDataAction(next)
        if (result.ok) return
        if (previous) read.update(() => previous)
        toast.error(errorText(result))
    }

    const aiData = read.data
    return (
        <section className="flex min-w-0 flex-col gap-5 border-t border-border pt-8">
            <div className="space-y-1">
                <h2 className="text-lg font-semibold tracking-[-0.02em]">{t('title')}</h2>
                <p className="text-sm text-pretty text-muted-foreground">{t('line')}</p>
            </div>
            {aiData === undefined ? (
                read.error ? (
                    <ReadError error={read.error} onRetry={read.retry} />
                ) : (
                    <AiDataSkeleton />
                )
            ) : (
                <OrganizationAiData
                    value={aiData}
                    onChange={settings => void change({ ...aiData, ...settings })}
                    disabledReason={blockReason}
                    workspacesMayChange={{ value: aiData.workspacesMayChange, onChange: workspacesMayChange => void change({ ...aiData, workspacesMayChange }) }}
                />
            )}
        </section>
    )
}
