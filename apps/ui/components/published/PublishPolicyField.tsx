'use client'

import { PanelRadioGroup, PanelRow, PanelSection } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useEffect, useState, type ComponentType } from 'react'

import { getPublishSettingsAction, type PublishSettings } from '@/app/api/_actions/publish.actions'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Skeleton } from '@/components/ui/skeleton'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import type { PublishPolicy } from '@/lib/published/access'
import { EyeOffIcon, GlobeIcon, UsersIcon } from '@/lib/icons'

const POLICY_ORDER: readonly PublishPolicy[] = ['people', 'anyone', 'never']

const POLICY_ICON: Record<PublishPolicy, ComponentType<{ className?: string }>> = { people: UsersIcon, anyone: GlobeIcon, never: EyeOffIcon }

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

// Whether what the coworkers publish may leave the workspace: three rows, one picked.
export function PublishPolicyField({ value, onChange, publicLinks, workspaceName, disabledReason }: { value: PublishPolicy | null; onChange: (policy: PublishPolicy) => void; publicLinks: number; workspaceName: string; disabledReason?: string }) {
    const t = useTranslations('published.policy')
    const [confirmingNever, setConfirmingNever] = useState(false)

    const pick = (policy: PublishPolicy) => {
        if (policy === 'never' && value !== 'never' && publicLinks > 0) return setConfirmingNever(true)
        onChange(policy)
    }

    return (
        <PanelSection label={t('label')} description={t('hint')}>
            <TooltipDisabledReason reason={disabledReason} className="flex w-full">
                <PanelRadioGroup label={t('label')}>
                    {POLICY_ORDER.map(policy =>
                        value === null ? (
                            <PanelRow key={policy} icon={POLICY_ICON[policy]} title={<Skeleton className="h-4 w-56 max-w-full" />} description={<Skeleton className="mt-1 h-3 w-40 max-w-full" />} />
                        ) : (
                            <PanelRow key={policy} icon={POLICY_ICON[policy]} title={t(`${policy}.title`)} description={t(`${policy}.hint`, { workspace: workspaceName })} onClick={() => pick(policy)} disabled={!!disabledReason} checked={value === policy} />
                        ),
                    )}
                </PanelRadioGroup>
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
        </PanelSection>
    )
}
