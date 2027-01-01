'use client'

import { GlassStatus } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'

import { Button } from '@/components/ui/button'
import { CopyIconButton } from '@/components/ui/copy-icon-button'
import { breakableAfter } from '@/lib/breakable-text'
import { CopyIcon } from '@/lib/icons'
import { useCopy } from '@/lib/use-copy'

import { dnsRecordLines } from './dns-record-lines'

export type DnsRecord = { type: 'CNAME' | 'TXT' | 'MX'; name: string; value: string; priority?: number | null }

// Every record of a domain in one prompt, for an assistant that manages its DNS to publish them all at once.
export function CopyRecordsPrompt({ domain, records, onCopy }: { domain: string; records: readonly DnsRecord[]; onCopy?: () => void }) {
    const t = useTranslations('organization.domains')
    const { copied, copy } = useCopy()
    return (
        <Button variant="outline" size="sm" onClick={() => (copy(t('prompt', { domain, records: dnsRecordLines(records) })), onCopy?.())}>
            {copied ? <GlassStatus size="xs" animated /> : <CopyIcon />}
            <span className="max-sm:sr-only">{t('copyPrompt')}</span>
        </Button>
    )
}

// The records of a domain as a table, the way a DNS provider lists them: one header, one line each,
// the name and the value copied on their own, and wrapped rather than cut, after a dot when there is one:
// a verification token never fits on one line. Under `sm` every record stacks its three cells.
export function DnsRecordTable({ records, onCopy }: { records: DnsRecord[]; onCopy?: () => void }) {
    const t = useTranslations('organization.domains.record')
    const columns = 'sm:grid sm:grid-cols-[4.5rem_minmax(0,1fr)_minmax(0,1.4fr)]'
    return (
        <div className="overflow-hidden rounded-lg border border-border">
            <div className={`hidden bg-muted/60 px-3 py-2 font-mono text-xs text-muted-foreground ${columns}`}>
                <span>{t('type')}</span>
                <span>{t('name')}</span>
                <span>{t('value')}</span>
            </div>
            {records.map(record => (
                <div key={`${record.type} ${record.name} ${record.value}`} className={`flex flex-col gap-1 border-t border-border px-3 py-2 font-mono text-sm max-sm:[&:nth-child(2)]:border-t-0 sm:items-center sm:gap-3 ${columns}`}>
                    <span className="text-muted-foreground sm:text-foreground">
                        {record.type}
                        {record.priority != null && <span className="font-sans text-xs text-muted-foreground max-sm:ms-2 sm:block">{t('priority', { priority: record.priority })}</span>}
                    </span>
                    <RecordCell value={record.name} copy={t('copyName')} onCopy={onCopy} />
                    <RecordCell value={record.value} copy={t('copyValue')} onCopy={onCopy} />
                </div>
            ))}
        </div>
    )
}

function RecordCell({ value, copy, onCopy }: { value: string; copy: string; onCopy?: () => void }) {
    return (
        <span className="flex min-w-0 items-center gap-1">
            <span className="min-w-0 [overflow-wrap:anywhere]">{breakableAfter('.', value)}</span>
            <CopyIconButton value={value} label={copy} onCopy={onCopy} />
        </span>
    )
}
