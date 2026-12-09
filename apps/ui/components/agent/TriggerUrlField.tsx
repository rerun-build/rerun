'use client'

import { GlassStatus } from '@rerun/ui/primitives'
import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { CopyIcon, Loader2Icon, RotateCwIcon } from '@/lib/icons'
import { useTriggerUrl } from '@/lib/triggers/use-trigger-url'
import { useCopy } from '@/lib/use-copy'
import { useTranslations } from 'next-intl'

type TriggerUrlFieldProps = {
    agentId: string
    slug: string
    token: string
    // The trigger also checks its caller, so holding the URL is no longer enough to start a run.
    verified?: boolean
    rotating: boolean
    onRotate: () => void
    // Why issuing a new secret is out of reach: copying the URL stays open.
    rotateDisabledReason?: string
}

export function TriggerUrlField({ agentId, slug, token, verified = false, rotating, onRotate, rotateDisabledReason }: TriggerUrlFieldProps) {
    const t = useTranslations('agent.triggerUrlField')
    const { copied, copy: copyText } = useCopy()
    const url = useTriggerUrl(agentId, slug, token)
    const copy = () => copyText(url)

    // A trigger copied from an archive arrives without a secret. Its URL would end on an empty
    // segment that answers 404 to every caller, so none is shown until a rotation issues one.
    if (!token) {
        return (
            <Field label={t('label')} helperText={t('noSecretHelper')}>
                <div className="flex items-center gap-1.5">
                    <p className="flex min-h-8 min-w-0 flex-1 items-center rounded-md border border-dashed border-input px-3 py-1.5 text-xs text-muted-foreground">{t('noSecret')}</p>
                    <TooltipDisabledReason reason={rotateDisabledReason}>
                        <Button size="sm" variant="outline" onClick={onRotate} disabled={rotating || !!rotateDisabledReason}>
                            {rotating ? <Loader2Icon className="size-3.5 animate-spin" /> : t('getUrl')}
                        </Button>
                    </TooltipDisabledReason>
                </div>
            </Field>
        )
    }

    return (
        <Field label={t('label')} helperText={verified ? t('verifiedHelper') : t('helper')}>
            <div className="flex items-center gap-1.5">
                <code className="flex h-8 min-w-0 flex-1 items-center truncate rounded-md border border-input bg-muted/40 px-3 font-mono text-xs">{url}</code>
                <Button size="icon-sm" variant="outline" aria-label={t('copy')} onClick={copy}>
                    {copied ? <GlassStatus size="xs" animated /> : <CopyIcon className="size-3.5" />}
                </Button>
                <TooltipDisabledReason reason={rotateDisabledReason}>
                    <ConfirmDialog
                        title={t('rotateConfirm')}
                        description={t('rotateDescription')}
                        confirmVariant="default"
                        confirmLabel={t('rotateAction')}
                        onConfirm={onRotate}
                    >
                        <Button size="icon-sm" variant="outline" aria-label={t('rotate')} title={rotateDisabledReason ? undefined : t('rotate')} disabled={rotating || !!rotateDisabledReason}>
                            {rotating ? <Loader2Icon className="size-3.5 animate-spin" /> : <RotateCwIcon className="size-3.5" />}
                        </Button>
                    </ConfirmDialog>
                </TooltipDisabledReason>
            </div>
        </Field>
    )
}
