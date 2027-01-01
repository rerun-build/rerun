'use client'

import { useTranslations } from 'next-intl'
import Link from 'next/link'

import { consoleWorkspacePath } from '@/ee/lib/organizations/console-routes'
import { cn } from '@/lib/utils'

import { SquareLogo } from '../SquareLogo'
import type { AccessClient } from './profiles'

const CHIPS_SHOWN = 8
const CHIP = 'inline-flex h-6 max-w-full min-w-0 items-center gap-1.5 rounded-full bg-background text-xs ring-1 ring-border/70'

// `linked`: each one leads to its client's page. Left out inside a row that is a button of its own.
export function ClientChips({ clients, linked = false }: { clients: AccessClient[]; linked?: boolean }) {
    const t = useTranslations('organization.access')
    if (clients.length === 0) return null
    const beyond = clients.length - CHIPS_SHOWN
    return (
        <span className="flex flex-wrap gap-1.5">
            {(linked ? clients : clients.slice(0, CHIPS_SHOWN)).map(client => {
                const content = (
                    <>
                        <SquareLogo name={client.name} iconUrl={client.iconUrl} className="size-5 rounded-full text-[9px]" />
                        <span className="truncate">{client.name}</span>
                    </>
                )
                return linked ? (
                    <Link key={client.id} href={consoleWorkspacePath(client.id)} className={cn(CHIP, 'ps-0.5 pe-2.5 transition-shadow duration-(--motion-fast) ease-standard outline-none hover:ring-foreground/25 focus-visible:ring-2 focus-visible:ring-ring')}>
                        {content}
                    </Link>
                ) : (
                    <span key={client.id} className={cn(CHIP, 'ps-0.5 pe-2.5')}>
                        {content}
                    </span>
                )
            })}
            {!linked && beyond > 0 && <span className={cn(CHIP, 'px-2 text-muted-foreground tabular-nums')}>{t('more', { count: beyond })}</span>}
        </span>
    )
}
