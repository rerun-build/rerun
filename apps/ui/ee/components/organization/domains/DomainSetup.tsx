'use client'

import { MOTION } from '@rerun/ui/motion'
import { GlassStatus } from '@rerun/ui/primitives'
import { AnimatedSize } from '@rerun/ui/steps'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState, type MouseEvent } from 'react'

import { ConfirmDialog } from '@/components/dialogs/ConfirmDialog'
import { Step } from '@/components/published/domain/PageDomainSetup'
import { Button } from '@/components/ui/button'
import { CopyIconButton } from '@/components/ui/copy-icon-button'
import { breakableAfter } from '@/lib/breakable-text'
import { GlobeIcon } from '@/lib/icons'

import type { WriteGuard } from '../frame/WriteGuard'
import type { ConsoleDomain, ConsoleResult } from '../types'
import { DomainField } from './DomainField'
import { DomainMenu } from './DomainMenu'
import { CheckButton, CheckedAgo, CheckRow, DomainRecords, ProblemBanner } from './records'
import { setupOf, setupStatusOf, type SetupDomain } from './setup-domain'
import { StatusText } from './StatusText'
import { TextToggle } from './TextToggle'

type DomainSetupProps = {
    defaultHostname: string
    domain: ConsoleDomain | null
    checking: boolean
    held: WriteGuard
    onAdd: (hostname: string) => Promise<ConsoleResult>
    onCheck: () => void
    onRemove: () => void
    // Offered to an organization that keeps its default address for now.
    onSkip?: () => void
}

type SetupProps = Omit<DomainSetupProps, 'domain' | 'onAdd' | 'onSkip'> & { domain: SetupDomain }

// The app domain of an organization, from the name typed to the address its clients open.
export function DomainSetup({ domain, onAdd, onSkip, ...props }: DomainSetupProps) {
    if (!domain) return <NewDomain defaultHostname={props.defaultHostname} held={props.held} onAdd={onAdd} onSkip={onSkip} />
    const setup = setupOf(domain)
    if (setup.stage === 'live') return <LiveDomain {...props} domain={setup} />
    if (setup.stage === 'lost') return <LostDomain {...props} domain={setup} />
    return <DomainTimeline {...props} domain={setup} />
}

function NewDomain({ defaultHostname, held, onAdd, onSkip }: Pick<DomainSetupProps, 'defaultHostname' | 'held' | 'onAdd' | 'onSkip'>) {
    const t = useTranslations('organization.domains')
    return (
        <div className="flex flex-col gap-3">
            <p className="text-sm font-medium">{t('setup.enter')}</p>
            <DomainField leading kind="app" placeholder="app.yourbrand.com" refusal={(problem, hostname) => t(`refusal.${problem}`, { hostname })} held={held} onAdd={onAdd} />
            <NoDomain defaultHostname={defaultHostname} onSkip={onSkip && held.guard(onSkip)} />
        </div>
    )
}

function NoDomain({ defaultHostname, onSkip }: { defaultHostname: string; onSkip?: (event: MouseEvent) => void }) {
    const t = useTranslations('organization.domains.noDomain')
    const [open, setOpen] = useState(false)
    return (
        <div className="flex flex-col">
            <TextToggle open={open} onToggle={() => setOpen(!open)}>
                {t('ask')}
            </TextToggle>
            <AnimatedSize>
                {open && (
                    <motion.div {...MOTION.fade} className="pt-3">
                        <div className="flex flex-col gap-3 rounded-xl bg-muted/60 p-4">
                            <div className="space-y-1 text-sm text-pretty">
                                <p>{t('buy')}</p>
                                <p className="text-muted-foreground">{t('keep', { hostname: defaultHostname })}</p>
                            </div>
                            {onSkip && (
                                <Button variant="outline" size="sm" onClick={onSkip} className="self-start">
                                    {t('skip')}
                                </Button>
                            )}
                        </div>
                    </motion.div>
                )}
            </AnimatedSize>
        </div>
    )
}

function DomainTimeline({ domain, checking, held, onCheck, onRemove }: SetupProps) {
    const t = useTranslations('organization.domains.setup')
    const { hostname, records, error, lastCheckedAt } = domain
    return (
        <ol>
            <Step state="done" title={t('enter')}>
                <DomainLine domain={domain} checking={checking} held={held} onRemove={onRemove} />
            </Step>
            <Step state="current" title={t('records', { count: records.length })} description={t('recordsLine')}>
                <DomainRecords kind="app" domain={domain} />
            </Step>
            <Step state={checking || error || lastCheckedAt ? 'current' : 'next'} title={t('check')} description={lastCheckedAt ? <CheckedAgo at={lastCheckedAt} /> : t('checkLine')} action={<CheckButton checking={checking} held={held} onCheck={onCheck} />}>
                <ProblemBanner domain={domain} checking={checking} />
            </Step>
            <Step state="next" title={t('live')} description={t('liveLine', { hostname })} />
        </ol>
    )
}

// Another domain takes other records: the one being changed is given up first.
function DomainLine({ domain, checking, held, onRemove }: Pick<SetupProps, 'domain' | 'checking' | 'held' | 'onRemove'>) {
    const t = useTranslations('organization.domains')
    const { hostname } = domain
    const [confirming, setConfirming] = useState(false)
    return (
        <div className="flex min-w-0 items-center gap-3 rounded-lg border border-border bg-muted/60 py-1.5 ps-3 pe-1.5">
            <GlobeIcon className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate font-mono text-sm" title={hostname}>
                {hostname}
            </span>
            <StatusText compact status={setupStatusOf(domain, checking)} />
            <Button variant="ghost" size="xs" onClick={held.guard(() => setConfirming(true))}>
                {t('change.action')}
            </Button>
            <ConfirmDialog open={confirming} onOpenChange={setConfirming} title={t('change.title', { hostname })} description={t('change.description')} confirmLabel={t('change.action')} onConfirm={onRemove} />
        </div>
    )
}

function LiveDomain({ defaultHostname, domain: { hostname }, held, onRemove }: SetupProps) {
    const t = useTranslations('organization.domains')
    return (
        <motion.div {...MOTION.rise} className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
                <GlassStatus tone="success" size="lg" animated />
                <div className="min-w-0 flex-1">
                    <p className="text-base font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]">{breakableAfter('.', t('live.title', { hostname }))}</p>
                    <p className="text-sm text-pretty text-muted-foreground">{t('live.line')}</p>
                </div>
                <CopyIconButton value={`https://${hostname}`} label={t('copyAddress')} />
                <DomainMenu hostname={hostname} removeLine={t('removeConfirm.app', { hostname: defaultHostname })} held={held} onRemove={onRemove} />
            </div>
            <p className="text-xs text-pretty text-muted-foreground">{t('live.defaultStays', { hostname: defaultHostname })}</p>
        </motion.div>
    )
}

function LostDomain({ defaultHostname, domain, checking, held, onCheck, onRemove }: SetupProps) {
    const t = useTranslations('organization.domains')
    const { hostname, lastCheckedAt } = domain
    return (
        <div className="flex flex-col gap-4">
            <div className="flex items-start gap-2">
                <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-base font-semibold tracking-[-0.01em] [overflow-wrap:anywhere]">{t('lost.title', { hostname })}</p>
                    <p className="text-sm text-pretty text-muted-foreground">{t('lost.line', { hostname: defaultHostname })}</p>
                </div>
                <DomainMenu hostname={hostname} removeLine={t('removeConfirm.app', { hostname: defaultHostname })} held={held} onRemove={onRemove} />
            </div>
            <DomainRecords kind="app" domain={domain} />
            <ProblemBanner domain={domain} checking={checking} />
            <CheckRow checking={checking} lastCheckedAt={lastCheckedAt} held={held} onCheck={onCheck} />
        </div>
    )
}
