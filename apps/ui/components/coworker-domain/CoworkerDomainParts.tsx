'use client'

import type { AddressedCoworker, EmailDomainStatus } from '@rerun/contracts'
import { fullDateTime } from '@rerun/i18n/format'
import { CoworkerFace } from '@rerun/ui/inbox'
import { MOTION } from '@rerun/ui/motion'
import { GlassStatus, PanelList, PanelRow } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale, useTranslations } from 'next-intl'
import { useState, type FormEvent } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { CopyRecordsPrompt, DnsRecordTable } from '@/components/domains/DnsRecordFields'
import { Button } from '@/components/ui/button'
import { CopyIconButton } from '@/components/ui/copy-icon-button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { TooltipDisabledReason, TooltipLabeled } from '@/components/ui/tooltip'
import { EllipsisIcon, RefreshCwIcon, Trash2Icon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import { readCoworkerDomain, type CoworkerDomain, type CoworkerDomainViewProps } from './coworker-domain'

// The domain being typed, checked as it is left, then sent.
export function useDomainForm(onAdd: CoworkerDomainViewProps['onAdd'], onAdded?: () => void) {
    const t = useTranslations('workspace.settings.coworkerDomain')
    const [typed, setTyped] = useState('')
    const [left, setLeft] = useState(false)
    const [sending, setSending] = useState(false)
    const [error, setError] = useState<string | null>(null)
    const { domain, valid } = readCoworkerDomain(typed)
    const problemText = !valid && left && typed ? t('invalid') : undefined

    const submit = async (event?: FormEvent) => {
        event?.preventDefault()
        setLeft(true)
        if (!valid || sending) return
        setSending(true)
        setError(null)
        const result = await onAdd(domain)
        setSending(false)
        if (result.ok) onAdded?.()
        else setError(result.error)
    }

    return {
        typed,
        domain: valid ? domain : null,
        sending,
        error: error ?? problemText,
        canSubmit: !!typed.trim() && !(left && !valid),
        submit,
        inputProps: {
            value: typed,
            onBlur: () => setLeft(true),
            onChange: (value: string) => (setTyped(value), setError(null)),
        },
    }
}

export function DomainField({ id, form, autoFocus }: { id: string; form: ReturnType<typeof useDomainForm>; autoFocus?: boolean }) {
    const t = useTranslations('organization.domains.coworkerEmail.dialog')
    return (
        <Field label={t('domain')} htmlFor={id} error={form.error}>
            <Input
                id={id}
                autoFocus={autoFocus}
                autoCapitalize="none"
                autoComplete="off"
                spellCheck={false}
                inputMode="url"
                placeholder="acme.com"
                value={form.inputProps.value}
                aria-invalid={!!form.error || undefined}
                onBlur={form.inputProps.onBlur}
                onChange={event => form.inputProps.onChange(event.target.value)}
            />
        </Field>
    )
}

function StatusDot({ tone }: { tone: 'warning' | 'destructive' }) {
    return <span aria-hidden className={cn('size-1.5 shrink-0 rounded-full', tone === 'warning' ? 'bg-warning' : 'bg-destructive')} />
}

// Where the workspace's own domain stands, in a word: waiting for its records, failed its check, verified.
export function DomainStatusChip({ status }: { status: EmailDomainStatus }) {
    const t = useTranslations('workspace.settings.coworkerDomain.status')
    return (
        <AnimatePresence mode="popLayout" initial={false}>
            <motion.span key={status} {...MOTION.fade} className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
                {status === 'verified' ? <GlassStatus size="xs" /> : <StatusDot tone={status === 'pending' ? 'warning' : 'destructive'} />}
                {t(status)}
            </motion.span>
        </AnimatePresence>
    )
}

export function CheckButton({ checking, blockReason, onCheck }: { checking: boolean; blockReason?: string; onCheck: () => void }) {
    const t = useTranslations('organization.domains')
    const button = (
        <Button variant="ghost" size="icon-sm" aria-label={t('check')} disabled={!!blockReason} loading={checking} onClick={onCheck}>
            <RefreshCwIcon />
        </Button>
    )
    if (blockReason) return <TooltipDisabledReason reason={blockReason}>{button}</TooltipDisabledReason>
    return <TooltipLabeled label={t('check')}>{button}</TooltipLabeled>
}

// Removing is never held back by the plan: a workspace that stopped paying still takes its domain off.
export function DomainMenu({ domain, onRemove }: { domain: string; onRemove: () => void }) {
    const t = useTranslations('organization.domains')
    const tCoworker = useTranslations('organization.domains.coworkerEmail')
    const [confirming, setConfirming] = useState(false)
    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon-sm" aria-label={t('more', { hostname: domain })} className="shrink-0 text-muted-foreground">
                        <EllipsisIcon />
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-40">
                    <DropdownMenuItem variant="destructive" onSelect={() => setConfirming(true)}>
                        <Trash2Icon />
                        {t('remove')}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            <ConfirmDialog open={confirming} onOpenChange={setConfirming} title={t('removeConfirm.title', { hostname: domain })} description={tCoworker('removeDescription')} confirmLabel={t('removeConfirm.confirm')} onConfirm={onRemove} />
        </>
    )
}

// The records to publish, what the last check found, and the prompt that publishes them all.
export function DomainRecords({ domain }: { domain: CoworkerDomain }) {
    const t = useTranslations('organization.domains')
    const locale = useLocale()
    return (
        <div className="flex flex-col gap-2">
            {domain.problem && (
                <p className="flex items-center gap-2 text-sm">
                    <StatusDot tone={domain.status === 'error' ? 'destructive' : 'warning'} />
                    <span className="min-w-0 break-words">{domain.problem}</span>
                </p>
            )}
            <DnsRecordTable records={domain.records} />
            <div className="flex flex-wrap items-center gap-2 pt-1">
                <CopyRecordsPrompt domain={domain.domain} records={domain.records} />
                {domain.lastCheckedAt && <span className="ms-auto text-xs text-muted-foreground">{t('checkedAt', { time: fullDateTime(domain.lastCheckedAt, locale) })}</span>}
            </div>
        </div>
    )
}

// Every coworker under its address on this domain, which swaps in as it is typed. `copyable` on the page,
// where the addresses are the real ones.
export function AddressPreview({ coworkers, domain, muted, copyable }: { coworkers: AddressedCoworker[]; domain: string; muted?: boolean; copyable?: boolean }) {
    const t = useTranslations('organization.domains')
    return (
        <PanelList>
            {coworkers.map(coworker => (
                <PanelRow
                    key={coworker.agentId}
                    leading={<CoworkerFace agentId={coworker.agentId} size={28} />}
                    title={coworker.name}
                    actions={copyable && <CopyIconButton value={`${coworker.localPart}@${domain}`} label={t('copyAddress')} />}
                    description={
                        <span className={cn('flex min-w-0 font-mono transition-opacity duration-(--motion-fast) ease-standard', muted && 'opacity-60')}>
                            <span className="shrink-0">{coworker.localPart}@</span>
                            <AnimatePresence mode="popLayout" initial={false}>
                                <motion.span key={domain} {...MOTION.fade} className="truncate">
                                    {domain}
                                </motion.span>
                            </AnimatePresence>
                        </span>
                    }
                />
            ))}
        </PanelList>
    )
}
