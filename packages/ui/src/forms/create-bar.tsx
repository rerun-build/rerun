'use client'

import { formatList } from '@rerun/i18n/format'

import { useKitTranslations, useUiLocale } from '../locale'
import { Button } from '../primitives/button'
import { GlassStatus } from '../primitives/glass-status'
import { TooltipDisabledReason } from '../primitives/tooltip'
import { ActionBar } from './action-bar'

/** The bar of a form that creates something: it says what is still needed, and submits the form around it. */
export function CreateBar({
    missing,
    disabledReason,
    creating = false,
    createLabel,
    onCancel,
}: {
    /** The labels of the fields still empty. */
    missing: string[]
    disabledReason?: string
    creating?: boolean
    createLabel: string
    onCancel: () => void
}) {
    const t = useKitTranslations()
    const locale = useUiLocale()
    const ready = missing.length === 0 && !disabledReason

    return (
        <ActionBar
            statusKey={ready ? 'ready' : 'missing'}
            tone={ready ? 'strong' : 'muted'}
            status={
                <>
                    {ready && <GlassStatus size="xs" animated />}
                    <span className="min-w-0 py-1 text-pretty">{ready ? t('forms.createBar.ready') : (disabledReason ?? t('forms.createBar.missing', { fields: formatList(missing, locale) }))}</span>
                </>
            }
        >
            <Button type="button" variant="ghost" size="sm" disabled={creating} onClick={onCancel}>
                {t('forms.createBar.cancel')}
            </Button>
            <TooltipDisabledReason reason={disabledReason}>
                <Button type="submit" size="sm" loading={creating} disabled={!ready}>
                    {createLabel}
                </Button>
            </TooltipDisabledReason>
        </ActionBar>
    )
}
