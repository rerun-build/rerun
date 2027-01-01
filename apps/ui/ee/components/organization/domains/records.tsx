'use client'

import { track } from '@rerun/analytics/client'
import type { WhiteLabelDomainKind } from '@rerun/analytics'
import { timeAgo } from '@rerun/i18n/format'
import { MOTION } from '@rerun/ui/motion'
import { GlassStatus } from '@rerun/ui/primitives'
import { AnimatedSize } from '@rerun/ui/steps'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { useState } from 'react'

import { dnsRecordLines } from '@/components/domains/dns-record-lines'
import { CopyRecordsPrompt, DnsRecordTable } from '@/components/domains/DnsRecordFields'
import { Button } from '@/components/ui/button'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { CopyIcon, MailIcon, RefreshCwIcon, TriangleAlertIcon } from '@/lib/icons'
import { useCopy } from '@/lib/use-copy'

import type { WriteGuard } from '../frame/WriteGuard'
import type { SetupDomain } from './setup-domain'
import { TextToggle } from './TextToggle'

type RecordsProps = { kind: WhiteLabelDomainKind; domain: SetupDomain }

// The records to publish, and the two ways to have someone else publish them: an AI app, or whoever holds the DNS.
export function DomainRecords({ kind, domain }: RecordsProps) {
    const copied = (how: 'field' | 'prompt') => () => track('white_label_domain_records_copied', { kind, how })
    return (
        <div className="flex flex-col gap-3">
            <DnsRecordTable records={domain.records} onCopy={copied('field')} />
            <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                <CopyRecordsPrompt domain={domain.hostname} records={domain.records} onCopy={copied('prompt')} />
                <HandOff kind={kind} domain={domain} />
            </div>
        </div>
    )
}

function HandOff({ kind, domain }: RecordsProps) {
    const t = useTranslations('organization.domains.handoff')
    const [open, setOpen] = useState(false)
    const toggle = () => {
        if (!open) track('white_label_domain_handoff_opened', { kind })
        setOpen(!open)
    }
    return (
        <div className="flex min-w-0 flex-col pt-1.5 max-sm:w-full">
            <TextToggle open={open} onToggle={toggle}>
                {t('ask')}
            </TextToggle>
            <AnimatedSize>
                {open && (
                    <motion.div {...MOTION.fade} className="pt-4">
                        <HandOffForm kind={kind} domain={domain} />
                    </motion.div>
                )}
            </AnimatedSize>
        </div>
    )
}

// A mail written in the person's own mail app: nothing leaves from here.
function HandOffForm({ kind, domain: { hostname, records } }: RecordsProps) {
    const t = useTranslations('organization.domains.handoff')
    const [email, setEmail] = useState('')
    const { copied, copy } = useCopy()
    const body = t('body', { hostname, records: dnsRecordLines(records) })
    const mailto = `mailto:${encodeURIComponent(email.trim())}?subject=${encodeURIComponent(t('subject', { hostname }))}&body=${encodeURIComponent(body)}`
    const id = `handoff-${kind}-email`
    return (
        <div className="flex flex-col gap-4 rounded-xl bg-muted/60 p-4">
            <div className="space-y-1">
                <p className="text-sm font-medium">{t('title')}</p>
                <p className="text-xs text-pretty text-muted-foreground">{t('line')}</p>
            </div>
            <Field label={t('email')} htmlFor={id}>
                <Input id={id} type="email" placeholder="it@yourbrand.com" value={email} onChange={event => setEmail(event.target.value)} />
            </Field>
            <div className="flex flex-wrap gap-2">
                <Button asChild variant="outline" size="sm">
                    <a href={mailto}>
                        <MailIcon />
                        {t('send')}
                    </a>
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                        track('white_label_domain_records_copied', { kind, how: 'handoff_copy' })
                        void copy(body)
                    }}
                >
                    {copied ? <GlassStatus size="xs" animated /> : <CopyIcon />}
                    {t('copy')}
                </Button>
            </div>
        </div>
    )
}

// The one thing the last check found wrong.
export function ProblemBanner({ domain: { error, problem }, checking }: { domain: SetupDomain; checking: boolean }) {
    const t = useTranslations('organization.domains')
    return (
        <AnimatePresence initial={false}>
            {error && !checking && (
                <motion.div key={error} {...MOTION.collapse} role="status" className="overflow-hidden">
                    <div className="flex items-start gap-2.5 rounded-lg border border-destructive/20 bg-destructive/10 px-3 py-2.5 text-sm text-destructive">
                        <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
                        <span className="min-w-0 text-pretty">
                            {error}
                            {problem === 'elsewhere' && <span className="block text-xs opacity-80">{t('cloudflareTip')}</span>}
                        </span>
                    </div>
                </motion.div>
            )}
        </AnimatePresence>
    )
}

// The page is written on the server a moment earlier.
export function CheckedAgo({ at }: { at: string }) {
    const t = useTranslations('organization.domains')
    const locale = useLocale()
    return <span suppressHydrationWarning>{t('checkedAgo', { ago: timeAgo(at, locale) })}</span>
}

type CheckProps = { checking: boolean; held: WriteGuard; onCheck: () => void }

export function CheckButton({ checking, held, onCheck }: CheckProps) {
    const t = useTranslations('organization.domains')
    return (
        <Button variant="outline" size="sm" loading={checking} onClick={held.guard(onCheck)} className="shrink-0">
            <RefreshCwIcon />
            {t('check')}
        </Button>
    )
}

export function CheckRow({ lastCheckedAt, ...check }: CheckProps & { lastCheckedAt: string | null }) {
    return (
        <div className="flex flex-wrap items-center gap-3">
            <CheckButton {...check} />
            {lastCheckedAt && (
                <p className="min-w-0 text-xs text-muted-foreground">
                    <CheckedAgo at={lastCheckedAt} />
                </p>
            )}
        </div>
    )
}
