'use client'

import { useLocale, useTranslations } from 'next-intl'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { TooltipDisabledReason } from '@/components/ui/tooltip'
import { formatBytes } from '@/lib/files/format'
import { Link2 } from '@/lib/icons'

import type { ShareFlow } from './useShareAgentFlow'

type CreateLinkButtonProps = {
    flow: ShareFlow
    // How many coworkers the link carries.
    count: number
    confirmTitle: string
    packing: string
    // Why the caller may not create it.
    refusedReason?: string
}

// Sending coworkers alone needs no ceremony. Sending someone's memories, database or files out of the
// workspace does, and the confirmation spells out what that means rather than asking twice.
export function CreateLinkButton({ flow, count, confirmTitle, packing, refusedReason }: CreateLinkButtonProps) {
    const locale = useLocale()
    const t = useTranslations('agent.shareAgentDialog')
    const contents = flow.plan?.contents
    // A switch turned on over an empty bucket carries nothing, so there is nothing to confirm.
    const carried = contents
        ? [
              flow.include.memories && contents.memories.count > 0 ? t('carried.memories', { count: contents.memories.count }) : null,
              flow.include.database && contents.database.count > 0 ? t('carried.database', { size: formatBytes(contents.database.bytes, locale), count }) : null,
              flow.include.files && contents.files.count > 0 ? t('carried.files', { count: contents.files.count }) : null,
          ].filter((entry): entry is string => entry !== null)
        : []
    const button = (
        <Button type="button" size="lg" disabled={!!refusedReason || count === 0 || flow.busy || flow.loading || !flow.plan} onClick={carried.length > 0 ? undefined : () => void flow.create()}>
            <Link2 className="size-4" />
            {flow.busy ? packing : t('createLink')}
        </Button>
    )
    if (refusedReason) return <TooltipDisabledReason reason={refusedReason}>{button}</TooltipDisabledReason>
    if (carried.length === 0) return button

    return (
        <ConfirmDialog
            title={confirmTitle}
            description={t('confirmDescription', { items: new Intl.ListFormat(locale, { style: 'short', type: 'unit' }).format(carried), count })}
            confirmVariant="default"
            confirmLabel={t('createLink')}
            pending={flow.busy}
            onConfirm={() => void flow.create()}
        >
            {button}
        </ConfirmDialog>
    )
}
