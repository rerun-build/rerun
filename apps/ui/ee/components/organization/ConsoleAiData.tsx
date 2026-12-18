'use client'

import type { AiDataSettings, OrganizationAiData as OrganizationAiDataValue } from '@rerun/contracts'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { toast } from 'sonner'

import { AiDataSections, OrganizationAiData } from '@/components/settings/ai-data/AiDataPanel'
import { ReadError } from '@/components/ui/read-error'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { loadOrganizationAiDataAction, loadWorkspaceAiDataAction, saveOrganizationAiDataAction, saveWorkspaceAiDataAction } from '@/ee/actions/organization-ai-data.actions'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import { useActionRead } from '@/hooks/useActionRead'
import { RefusalError, useErrorText } from '@/hooks/useErrorText'

import { Section } from './parts'

function AiDataSkeleton() {
    return (
        <div className="space-y-3 pt-4">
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
// it is made, and put back if it is refused.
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
        <Section title={t('title')}>
            {aiData === undefined ? (
                read.error ? (
                    <div className="pt-4">
                        <ReadError error={read.error} onRetry={read.retry} />
                    </div>
                ) : (
                    <AiDataSkeleton />
                )
            ) : (
                <div className="pt-4">
                    <OrganizationAiData
                        value={aiData}
                        onChange={settings => void change({ ...aiData, ...settings })}
                        disabledReason={blockReason}
                        workspacesMayChange={{ value: aiData.workspacesMayChange, onChange: workspacesMayChange => void change({ ...aiData, workspacesMayChange }) }}
                    />
                </div>
            )}
        </Section>
    )
}

// One workspace: the organization's default, or a choice of its own.
export function WorkspaceAiDataSection({ workspaceId, blockReason }: { workspaceId: number; blockReason?: string }) {
    const t = useTranslations('organization.aiData')
    const tDefaults = useTranslations('organization.models.workspace')
    const errorText = useErrorText()
    const read = useActionRead(String(workspaceId), async () => {
        const result = await loadWorkspaceAiDataAction(workspaceId)
        if (!result.ok) throw new RefusalError(result)
        return result.aiData
    })

    async function change(next: AiDataSettings | null) {
        const previous = read.data
        if (previous && next) read.update(() => ({ followsDefaults: false, settings: next }))
        const result = await saveWorkspaceAiDataAction(workspaceId, next)
        if (result.ok) return read.update(() => result.aiData)
        if (previous) read.update(() => previous)
        toast.error(errorText(result))
    }

    const aiData = read.data
    return (
        <Section title={t('title')}>
            {aiData === undefined ? (
                read.error ? (
                    <div className="pt-4">
                        <ReadError error={read.error} onRetry={read.retry} />
                    </div>
                ) : (
                    <AiDataSkeleton />
                )
            ) : (
                <div className="space-y-6 pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                        <div className="min-w-0 flex-1 basis-48">
                            <p className="text-sm font-medium">{tDefaults('useDefaults')}</p>
                            <p className="text-sm text-muted-foreground">
                                {tDefaults.rich('useDefaultsHint', {
                                    link: chunks => (
                                        <Link href={CONSOLE_SECTIONS.models ?? '#'} className="underline underline-offset-2 hover:text-foreground">
                                            {chunks}
                                        </Link>
                                    ),
                                })}
                            </p>
                        </div>
                        <TooltipDisabledReason reason={blockReason}>
                            <Switch aria-label={tDefaults('useDefaults')} checked={aiData.followsDefaults} disabled={!!blockReason} onCheckedChange={on => void change(on ? null : aiData.settings)} />
                        </TooltipDisabledReason>
                    </div>
                    {!aiData.followsDefaults && <AiDataSections value={aiData.settings} onChange={next => void change(next)} disabledReason={blockReason} />}
                </div>
            )}
        </Section>
    )
}
