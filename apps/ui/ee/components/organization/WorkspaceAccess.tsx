'use client'

import type { WorkspaceFeatures } from '@rerun/contracts'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { ReadError } from '@/components/ui/read-error'
import { Switch } from '@/components/ui/switch'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { loadWorkspaceAccessAction, saveWorkspaceAccessAction } from '@/ee/actions/organization.actions'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import { useActionRead } from '@/hooks/useActionRead'
import { RefusalError, useErrorText } from '@/hooks/useErrorText'

import { AccessEditor, AccessEditorSkeleton } from './AccessEditor'
import { Section } from './parts'

// `null`: the workspace follows the organization's defaults.
type Draft = WorkspaceFeatures | null

// What the client of this workspace may do: the organization's defaults, or settings of its own.
export function WorkspaceAccess({ workspaceId, blockReason }: { workspaceId: number; blockReason?: string }) {
    const t = useTranslations('organization.access')
    const tCommon = useTranslations('common')
    const errorText = useErrorText()
    const [edited, setEdited] = useState<{ workspaceId: number; draft: Draft } | null>(null)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const read = useActionRead(String(workspaceId), async () => {
        const result = await loadWorkspaceAccessAction(workspaceId)
        if (!result.ok) throw new RefusalError(result)
        return result.access
    })
    const access = read.data ?? null

    const saved: Draft = access && !access.followsDefaults ? access.settings.features : null
    const draft = edited?.workspaceId === workspaceId ? edited.draft : saved
    const setDraft = (next: Draft) => setEdited({ workspaceId, draft: next })
    const dirty = access !== null && JSON.stringify(draft) !== JSON.stringify(saved)

    async function save() {
        setSaving(true)
        setError(null)
        const result = await saveWorkspaceAccessAction(workspaceId, draft === null ? null : { features: draft })
        setSaving(false)
        if (!result.ok) return setError(errorText(result))
        read.update(() => result.access)
        setEdited(null)
    }

    return (
        <Section
            title={t('title')}
            actions={
                dirty && (
                    <>
                        <Button variant="ghost" size="sm" disabled={saving} onClick={() => setDraft(saved)}>
                            {t('discard')}
                        </Button>
                        <Button size="sm" loading={saving} onClick={save}>
                            {tCommon('save')}
                        </Button>
                    </>
                )
            }
        >
            {access === null ? (
                <div className="pt-4">{read.error ? <ReadError error={read.error} onRetry={read.retry} /> : <AccessEditorSkeleton />}</div>
            ) : (
                <div className="space-y-6 pt-4">
                    {error && <p className="text-sm text-destructive">{error}</p>}
                    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                        <div className="min-w-0 flex-1 basis-48">
                            <p className="text-sm font-medium">{t('detail.useDefaults')}</p>
                            <p className="text-sm text-muted-foreground">
                                {t.rich('detail.useDefaultsHint', {
                                    link: chunks => (
                                        <Link href={CONSOLE_SECTIONS.access ?? '#'} className="underline underline-offset-2 hover:text-foreground">
                                            {chunks}
                                        </Link>
                                    ),
                                })}
                            </p>
                        </div>
                        <TooltipDisabledReason reason={blockReason}>
                            <Switch aria-label={t('detail.useDefaults')} checked={draft === null} disabled={!!blockReason} onCheckedChange={on => setDraft(on ? null : access.settings.features)} />
                        </TooltipDisabledReason>
                    </div>
                    {draft !== null && <AccessEditor value={draft} onChange={setDraft} disabledReason={blockReason} />}
                </div>
            )}
        </Section>
    )
}
