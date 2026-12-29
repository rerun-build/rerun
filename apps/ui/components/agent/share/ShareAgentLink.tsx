'use client'

import { GlassStatus } from '@rerun/ui/primitives'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { CopyIcon } from '@/lib/icons'
import { useCopy } from '@/lib/use-copy'
import { useTranslations } from 'next-intl'

export function ShareAgentLink({ url, reused, count = 1 }: { url: string; reused: boolean; count?: number }) {
    const { copied, copy } = useCopy()
    const t = useTranslations('agent.shareAgentLink')

    return (
        <Field
            label={t('label')}
            helperText={reused ? t('reused', { count }) : t('fresh', { count })}
        >
            <div className="flex items-center gap-1.5">
                <code className="flex h-8 min-w-0 flex-1 items-center truncate rounded-md border border-input bg-muted/40 px-3 font-mono text-xs">{url}</code>
                <Button size="icon-sm" variant="outline" aria-label={t('copy')} onClick={() => copy(url)}>
                    {copied ? <GlassStatus size="xs" animated /> : <CopyIcon className="size-3.5" />}
                </Button>
            </div>
        </Field>
    )
}
