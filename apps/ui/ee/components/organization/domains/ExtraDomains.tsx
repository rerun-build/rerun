'use client'

import { track } from '@rerun/analytics/client'
import { MOTION } from '@rerun/ui/motion'
import { PANEL_CARD, PanelSection } from '@rerun/ui/primitives'
import { AnimatedSize } from '@rerun/ui/steps'
import { motion } from 'motion/react'
import { useTranslations } from 'next-intl'
import { useState, type ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { CopyIconButton } from '@/components/ui/copy-icon-button'
import { ChevronDownIcon } from '@/lib/icons'
import { cn } from '@/lib/utils'

import type { WriteGuard } from '../frame/WriteGuard'
import { Section } from '../parts'
import type { ConsoleDomain } from '../types'
import { DomainMenu } from './DomainMenu'
import type { DomainsViewProps } from './DomainsView'
import { AddDomain, ExtraDomain, SetupBlock } from './ExtraDomain'
import { COWORKER_EMAIL_DOMAIN_CHECK, EMAIL_DOMAIN_CHECK, emailSetupOf, setupOf, type SetupDomain } from './setup-domain'
import { StatusText } from './StatusText'

type ExtraDomainsProps = Omit<DomainsViewProps, 'brand' | 'domains' | 'block'> & {
    held: WriteGuard
    // The app domains beside the one the page leads with, null until there is one.
    others: ConsoleDomain[] | null
}

const inSetup = (domain: SetupDomain | null) => !!domain && domain.stage !== 'live'

// Every other domain, folded: most agencies need them only once the app is on theirs. Open when one waits for its records.
export function ExtraDomains(props: ExtraDomainsProps) {
    const t = useTranslations('organization.domains')
    const pages = props.pages && setupOf(props.pages)
    const email = props.email.domain && emailSetupOf(props.email.domain)
    const coworker = props.coworkerEmail?.domain ? emailSetupOf(props.coworkerEmail.domain) : null
    const [open, setOpen] = useState(() => [pages, email, coworker, ...(props.others ?? []).map(setupOf)].some(inSetup))
    const toggle = () => {
        track('white_label_domains_extras_toggled', { open: !open })
        setOpen(!open)
    }
    return (
        <PanelSection
            label={t('extras.title')}
            aside={
                <Button variant="ghost" size="sm" aria-expanded={open} onClick={toggle}>
                    {t(open ? 'extras.hide' : 'extras.show')}
                    <ChevronDownIcon className={cn('transition-transform duration-(--motion-fast) ease-standard', open && 'rotate-180')} />
                </Button>
            }
        >
            <AnimatedSize className="-mx-1.5" innerClassName="px-1.5">
                {open && (
                    <motion.div {...MOTION.fade} className="grid grid-cols-[minmax(0,1fr)] items-start gap-x-10 gap-y-8 py-4 xl:grid-cols-2">
                        {props.others && <OtherAppDomains {...props} others={props.others} />}
                        {props.pagesDefaultHostname && <PagesBlock {...props} domain={pages} shared={props.pagesDefaultHostname} />}
                        <EmailBlock {...props} domain={email} />
                        {props.coworkerEmail && <CoworkerBlock {...props} domain={coworker} coworkerEmail={props.coworkerEmail} />}
                        <DefaultAddress hostname={props.defaultHostname} />
                    </motion.div>
                )}
            </AnimatedSize>
        </PanelSection>
    )
}

// `wide`: a table of records needs the whole width.
function Block({ name, title, info, wide = false, children }: { name: string; title: string; info?: string; wide?: boolean; children: ReactNode }) {
    return (
        <Section title={title} info={info} onInfo={() => track('white_label_domains_info_opened', { block: name })} className={cn(wide && 'xl:col-span-2')}>
            <div className={cn(PANEL_CARD, 'p-4 sm:p-5')}>{children}</div>
        </Section>
    )
}

function AddressLine({ hostname, children }: { hostname: string; children?: ReactNode }) {
    const t = useTranslations('organization.domains')
    return (
        <div className="flex items-center gap-2">
            <span className="min-w-0 flex-1 truncate font-mono text-sm" title={hostname}>
                {hostname}
            </span>
            <StatusText status="live" />
            <CopyIconButton value={`https://${hostname}`} label={t('copyAddress')} />
            {children}
        </div>
    )
}

function OtherAppDomains({ others, defaultHostname, checkingId, held, onAdd, onCheck, onRemove }: ExtraDomainsProps & { others: ConsoleDomain[] }) {
    const t = useTranslations('organization.domains')
    const removeLine = t('removeConfirm.app', { hostname: defaultHostname })
    return (
        <Block name="others" title={t('others.title')} wide={others.some(domain => inSetup(setupOf(domain)))}>
            <div className="flex flex-col gap-5">
                {others.map(domain => {
                    const setup = setupOf(domain)
                    if (inSetup(setup)) return <SetupBlock key={domain.id} kind="app" domain={setup} checking={domain.id === checkingId} removeLine={removeLine} held={held} onCheck={() => onCheck(domain)} onRemove={() => onRemove(domain)} />
                    return (
                        <AddressLine key={domain.id} hostname={domain.hostname}>
                            <DomainMenu hostname={domain.hostname} removeLine={removeLine} held={held} onRemove={() => onRemove(domain)} />
                        </AddressLine>
                    )
                })}
                <AddDomain kind="app" label={t('others.add')} placeholder="app.yourbrand.com" refusal={(problem, hostname) => t(`refusal.${problem}`, { hostname })} held={held} onAdd={onAdd} />
            </div>
        </Block>
    )
}

type BlockProps = ExtraDomainsProps & { domain: SetupDomain | null }

function PagesBlock({ domain, shared, pages, checkingId, held, onAddPages, onCheck, onRemove }: BlockProps & { shared: string }) {
    const t = useTranslations('organization.domains.pages')
    return (
        <Block name="pages" title={t('title')} info={t('info')} wide={inSetup(domain)}>
            <ExtraDomain
                kind="pages"
                domain={domain}
                current={t('address', { hostname: domain?.stage === 'live' ? domain.hostname : shared })}
                shared={t('shared')}
                own={t('own')}
                placeholder="clients.yourbrand-sites.com"
                hint={t('hint')}
                removeLine={t('removeDescription')}
                refusal={() => t('invalid')}
                checking={!!pages && pages.id === checkingId}
                held={held}
                onAdd={onAddPages}
                onCheck={() => pages && onCheck(pages)}
                onRemove={() => pages && onRemove(pages)}
            />
        </Block>
    )
}

function EmailBlock({ domain, email, checkingId, held, onSetEmail, onCheckEmail, onRemoveEmail }: BlockProps) {
    const t = useTranslations('organization.domains.email')
    return (
        <Block name="email" title={t('title')} info={t('info')} wide={inSetup(domain)}>
            <ExtraDomain
                kind="email"
                domain={domain}
                current={email.address}
                shared={t('shared')}
                own={t('own')}
                unavailable={email.available ? undefined : t('unavailable')}
                placeholder="mail.yourbrand.com"
                hint={t('hint')}
                removeLine={t('removeDescription')}
                onceLive={email.domain ? t('steps.verified', { address: email.domain.address }) : undefined}
                refusal={(problem, hostname) => t(problem, { hostname })}
                checking={checkingId === EMAIL_DOMAIN_CHECK}
                held={held}
                onAdd={onSetEmail}
                onCheck={onCheckEmail}
                onRemove={onRemoveEmail}
            />
        </Block>
    )
}

function CoworkerBlock({ domain, coworkerEmail, checkingId, held, onSetCoworkerEmail, onCheckCoworkerEmail, onRemoveCoworkerEmail }: BlockProps & { coworkerEmail: NonNullable<DomainsViewProps['coworkerEmail']> }) {
    const t = useTranslations('organization.domains.coworkerEmail')
    return (
        <Block name="coworker" title={t('title')} info={t('info')} wide={inSetup(domain)}>
            <ExtraDomain
                kind="coworker"
                domain={domain}
                current={`@${coworkerEmail.current}`}
                shared={t('shared')}
                own={t('own')}
                unavailable={coworkerEmail.available ? undefined : t('unavailable')}
                placeholder="agents.yourbrand.com"
                hint={t('hint')}
                removeLine={t('removeDescription')}
                onceLive={domain ? t('steps.verified', { domain: domain.hostname }) : undefined}
                refusal={(problem, hostname) => t(problem, { hostname })}
                checking={checkingId === COWORKER_EMAIL_DOMAIN_CHECK}
                held={held}
                onAdd={onSetCoworkerEmail}
                onCheck={onCheckCoworkerEmail}
                onRemove={onRemoveCoworkerEmail}
            />
        </Block>
    )
}

function DefaultAddress({ hostname }: { hostname: string }) {
    const t = useTranslations('organization.domains.default')
    return (
        <Block name="default" title={t('title')} info={t('info')}>
            <div className="flex flex-col gap-2">
                <AddressLine hostname={hostname} />
                <p className="text-xs text-pretty text-muted-foreground">{t('line')}</p>
            </div>
        </Block>
    )
}
