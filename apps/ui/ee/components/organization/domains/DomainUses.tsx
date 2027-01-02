'use client'

import type { WhiteLabelDomainKind } from '@rerun/analytics'
import type { Brand } from '@rerun/contracts'
import { PanelList, PanelRow } from '@rerun/ui/primitives'
import { useTranslations } from 'next-intl'
import { useState, type ComponentType, type ReactNode } from 'react'

import { DialogHeaderBar } from '@/components/dialogs/DialogHeaderBar'
import { Button } from '@/components/ui/button'
import { CopyIconButton } from '@/components/ui/copy-icon-button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { FileTextIcon, GlobeIcon, MailIcon, UsersIcon } from '@/lib/icons'

import type { WriteGuard } from '../frame/WriteGuard'
import { ConsolePage } from '../page/ConsolePage'
import type { ConsoleResult } from '../types'
import { DomainField } from './DomainField'
import { DomainMenu } from './DomainMenu'
import { SetupBlock } from './ExtraDomain'
import { setupStatusOf, type SetupDomain } from './setup-domain'
import { StatusText } from './StatusText'

// One thing the clients see that carries an address, and the domain of the agency behind it once there is one.
export type DomainUse = { kind: WhiteLabelDomainKind; domain: SetupDomain | null; shared: string }

type UseText = { icon: ComponentType<{ className?: string }>; title: string; line: string; placeholder: string; hint?: string; address: (host: string) => string }

const TEXT: Record<WhiteLabelDomainKind, UseText> = {
    app: { icon: GlobeIcon, title: 'App', line: 'Where your clients sign in', placeholder: 'app.yourbrand.com', address: host => host },
    pages: { icon: FileTextIcon, title: 'Published pages', line: 'Pages their coworkers put online', placeholder: 'clients.yourbrand-sites.com', hint: 'On another domain than your app.', address: host => `menu.${host}` },
    email: { icon: MailIcon, title: 'Emails', line: 'Sign-in codes, invitations and alerts', placeholder: 'mail.yourbrand.com', address: host => `hello@${host}` },
    coworker: { icon: UsersIcon, title: 'Coworker addresses', line: 'The email address of each coworker', placeholder: 'agents.yourbrand.com', address: host => `front-desk@${host}` },
}

export type DomainsProposalProps = {
    brand: Brand
    uses: DomainUse[]
    checking: WhiteLabelDomainKind | null
    held: WriteGuard
    onAdd: (kind: WhiteLabelDomainKind, hostname: string) => Promise<ConsoleResult>
    onCheck: (kind: WhiteLabelDomainKind) => void
    onRemove: (kind: WhiteLabelDomainKind) => void
}

const hostOf = ({ domain, shared }: DomainUse) => (domain?.stage === 'live' ? domain.hostname : shared)

// One line per thing the clients see: what it is, its address today, and the way to put it on the agency's domain.
export function DomainsList(props: DomainsProposalProps) {
    return (
        <DomainsPage {...props}>
            {open => (
                <PanelList>
                    {props.uses.map(use => {
                        const { icon, title, line, address } = TEXT[use.kind]
                        return (
                            <PanelRow
                                key={use.kind}
                                icon={icon}
                                title={title}
                                description={line}
                                actions={
                                    <span className="flex items-center gap-3">
                                        <span className="max-w-72 truncate font-mono text-xs text-muted-foreground max-sm:hidden" title={address(hostOf(use))}>
                                            {address(hostOf(use))}
                                        </span>
                                        <UseAction use={use} {...props} onOpen={() => open(use.kind)} />
                                    </span>
                                }
                            >
                                <span className="truncate font-mono text-xs text-muted-foreground sm:hidden">{address(hostOf(use))}</span>
                            </PanelRow>
                        )
                    })}
                </PanelList>
            )}
        </DomainsPage>
    )
}

type UseActionProps = Pick<DomainsProposalProps, 'checking' | 'held' | 'onRemove'> & { use: DomainUse; onOpen: () => void }

function UseAction({ use: { kind, domain, shared }, checking, held, onRemove, onOpen }: UseActionProps) {
    const t = useTranslations('organization.domains')
    if (!domain)
        return (
            <Button variant="outline" size="sm" onClick={held.guard(onOpen)}>
                {t('use')}
            </Button>
        )
    const status = setupStatusOf(domain, checking === kind)
    return (
        <span className="flex shrink-0 items-center gap-1.5">
            <StatusText status={status} />
            {domain.stage === 'live' ? (
                <>
                    <CopyIconButton value={domain.hostname} label={t('copyAddress')} />
                    <DomainMenu hostname={domain.hostname} removeLine={t('removeConfirm.app', { hostname: shared })} held={held} onRemove={() => onRemove(kind)} />
                </>
            ) : (
                <Button variant="outline" size="sm" className="ms-1.5" onClick={onOpen}>
                    Finish setup
                </Button>
            )}
        </span>
    )
}

function DomainsPage({ children, ...props }: DomainsProposalProps & { children: (open: (kind: WhiteLabelDomainKind) => void) => ReactNode }) {
    const t = useTranslations('organization.domains')
    const [opened, setOpened] = useState<WhiteLabelDomainKind>('app')
    const [open, setOpen] = useState(false)
    const use = props.uses.find(({ kind }) => kind === opened)
    return (
        <ConsolePage title={t('title')} lead="What your clients see, on your own domain.">
            {children(kind => {
                setOpened(kind)
                setOpen(true)
            })}
            <Dialog open={open} onOpenChange={setOpen}>
                <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">{use && <UseSetup key={opened} {...props} use={use} />}</DialogContent>
            </Dialog>
        </ConsolePage>
    )
}

// From the name typed to the records to copy, in one window.
function UseSetup({ use: { kind, domain, shared }, checking, held, onAdd, onCheck, onRemove }: DomainsProposalProps & { use: DomainUse }) {
    const t = useTranslations('organization.domains')
    const { icon, title, line, placeholder, hint } = TEXT[kind]
    const refusal = { app: 'refusal.invalid', pages: 'pages.invalid', email: 'email.invalid', coworker: 'coworkerEmail.invalid' } as const
    return (
        <>
            <DialogHeaderBar icon={icon} title={title} description={line} />
            {domain ? (
                <SetupBlock kind={kind} domain={domain} checking={checking === kind} removeLine={t('removeConfirm.app', { hostname: shared })} held={held} onCheck={() => onCheck(kind)} onRemove={() => onRemove(kind)} />
            ) : (
                <DomainField kind={kind} placeholder={placeholder} hint={hint} refusal={() => t(refusal[kind])} held={held} onAdd={hostname => onAdd(kind, hostname)} />
            )}
        </>
    )
}
