'use client'

import type { WorkspaceFeatures } from '@rerun/contracts'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { loadWorkspaceAccessAction, saveWorkspaceAccessAction } from '@/ee/actions/organization.actions'
import { CONSOLE_SECTIONS } from '@/ee/lib/organizations/console-routes'
import type { WorkspaceAccess as Access } from '@/ee/services/organization-workspace-access.service'
import { useErrorText } from '@/hooks/useErrorText'
import type { ActionFailure } from '@/lib/i18n/action-error'

import { AccessEditor, AccessEditorSkeleton } from './AccessEditor'
import { Section } from './parts'

// `null`: the workspace follows the organization's defaults.
type Draft = WorkspaceFeatures | null

// What the client of this workspace may do: the organization's defaults, or settings of its own.
export function WorkspaceAccess({ workspaceId, blockReason }: { workspaceId: number; blockReason?: string }) {
    const t = useTranslations('organization.access')
    const tCommon = useTranslations('common')
    const errorText = useErrorText()
    const [access, setAccess] = useState<Access | null>(null)
    const [draft, setDraft] = useState<Draft>(null)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const [loadFailure, setLoadFailure] = useState<ActionFailure | null>(null)

    useEffect(() => {
        let cancelled = false
        void loadWorkspaceAccessAction(workspaceId).then(result => {
            if (cancelled) return
            if (!result.ok) return setLoadFailure(result)
            setAccess(result.access)
            setDraft(result.access.followsDefaults ? null : result.access.settings.features)
        })
        return () => {
            cancelled = true
        }
    }, [workspaceId])

    const saved: Draft = access && !access.followsDefaults ? access.settings.features : null
    const dirty = access !== null && JSON.stringify(draft) !== JSON.stringify(saved)

    async function save() {
        setSaving(true)
        setError(null)
        const result = await saveWorkspaceAccessAction(workspaceId, draft === null ? null : { features: draft })
        setSaving(false)
        if (!result.ok) return setError(errorText(result))
        setAccess(result.access)
        setDraft(result.access.followsDefaults ? null : result.access.settings.features)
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
                <div className="pt-4">{loadFailure ? <p className="text-sm text-destructive">{errorText(loadFailure)}</p> : <AccessEditorSkeleton />}</div>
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
