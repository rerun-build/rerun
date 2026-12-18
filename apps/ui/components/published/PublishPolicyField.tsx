'use client'

import { useTranslations } from 'next-intl'
import { useEffect, useState } from 'react'

import { getPublishSettingsAction, type PublishSettings } from '@/app/api/_actions/publish.actions'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Field } from '@/components/ui/field'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import type { PublishPolicy } from '@/lib/published/access'
import { CheckIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

const POLICY_ORDER: readonly PublishPolicy[] = ['people', 'anyone', 'never']

// The policy as the workspace holds it, and the one picked in the form until it is saved.
export function usePublishPolicyDraft(enabled: boolean) {
    const [settings, setSettings] = useState<PublishSettings | null>(null)
    const [draft, setDraft] = useState<PublishPolicy | null>(null)

    useEffect(() => {
        if (!enabled) return
        let cancelled = false
        void getPublishSettingsAction().then(loaded => {
            if (cancelled) return
            setSettings(loaded)
            setDraft(loaded?.policy ?? null)
        })
        return () => {
            cancelled = true
        }
    }, [enabled])

    // Read again after a save, so what counts as changed is what the server now keeps. Awaited by the
    // save, so the form never shows its draft as unsaved in between.
    const reload = async () => {
        const loaded = await getPublishSettingsAction()
        setSettings(loaded)
        setDraft(loaded?.policy ?? null)
    }

    return { settings, draft, setDraft, changed: !!settings && !!draft && draft !== settings.policy, reload }
}

export function PublishPolicyField({ value, onChange, publicLinks, workspaceName, disabledReason }: { value: PublishPolicy | null; onChange: (policy: PublishPolicy) => void; publicLinks: number; workspaceName: string; disabledReason?: string }) {
    const t = useTranslations('published.policy')
    const [confirmingNever, setConfirmingNever] = useState(false)

    const pick = (policy: PublishPolicy) => {
        if (policy === 'never' && value !== 'never' && publicLinks > 0) return setConfirmingNever(true)
        onChange(policy)
    }

    return (
        <Field label={t('label')}>
            <TooltipDisabledReason reason={disabledReason} className="flex w-full">
                <div className="flex w-full flex-col gap-1.5">
                    {value === null
                        ? Array.from({ length: 3 }, (_, index) => <Skeleton key={index} className="h-14 w-full rounded-lg" />)
                        : POLICY_ORDER.map(policy => {
                              const selected = value === policy
                              return (
                                  <button key={policy} type="button" aria-pressed={selected} disabled={!!disabledReason} onClick={() => pick(policy)} className={cn('flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-start transition-colors disabled:cursor-not-allowed disabled:opacity-60', selected ? 'border-primary/40 ring-1 ring-primary/40' : 'border-border hover:border-foreground/20')}>
                                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                          <span className="text-sm">{t(`${policy}.title`)}</span>
                                          <span className="text-xs text-muted-foreground">{t(`${policy}.hint`, { workspace: workspaceName })}</span>
                                      </span>
                                      <span className={cn('mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border', selected ? 'border-primary bg-primary text-primary-foreground' : 'border-input')}>{selected && <CheckIcon className="size-2.5" />}</span>
                                  </button>
                              )
                          })}
                </div>
            </TooltipDisabledReason>
            {confirmingNever && (
                <ConfirmDialog
                    open
                    onOpenChange={next => !next && setConfirmingNever(false)}
                    title={t('turnOffTitle')}
                    description={t('turnOffDescription', { count: publicLinks, workspace: workspaceName })}
                    confirmLabel={t('turnOff')}
                    onConfirm={() => {
                        setConfirmingNever(false)
                        onChange('never')
                    }}
                />
            )}
        </Field>
    )
}
