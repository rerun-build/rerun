'use client'

import { useTranslations } from 'next-intl'

import { CopyIconButton } from '@/components/ui/copy-icon-button'

export type DnsRecord = { type: 'CNAME' | 'TXT' | 'MX'; name: string; value: string; priority?: number | null }

export function DnsRecordFields({ record }: { record: DnsRecord }) {
    const t = useTranslations('organization.domains.record')
    const cells = [
        { label: t('type'), value: record.type, note: record.priority == null ? null : t('priority', { priority: record.priority }), copy: null },
        { label: t('name'), value: record.name, note: null, copy: t('copyName') },
        { label: t('value'), value: record.value, note: null, copy: t('copyValue') },
    ]
    return (
        <dl className="grid grid-cols-[minmax(0,1fr)] rounded-lg bg-muted/60 max-sm:divide-y max-sm:divide-border sm:grid-cols-[5.5rem_minmax(0,0.8fr)_minmax(0,1fr)]">
            {cells.map(({ label, value, note, copy }) => (
                <div key={label} className="flex min-w-0 items-center gap-1 px-3 py-2.5">
                    <div className="min-w-0 flex-1">
                        <dt className="text-xs text-muted-foreground">{label}</dt>
                        <dd className="truncate font-mono text-sm" title={value}>
                            {value}
                        </dd>
                        {note && <dd className="truncate text-xs text-muted-foreground">{note}</dd>}
                    </div>
                    {copy && <CopyIconButton value={value} label={copy} />}
                </div>
            ))}
        </dl>
    )
}

