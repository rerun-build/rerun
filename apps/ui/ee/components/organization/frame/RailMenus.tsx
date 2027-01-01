'use client'

import { track } from '@rerun/analytics/client'
import { SUPPORT_CHAT_ENABLED } from '@rerun/cloud/support'
import { CardAvatar } from '@rerun/ui/chat'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { AGENCY_CALL_URL } from '@/ee/lib/organizations/agency-call'
import { CONSOLE_HOME, START_PATH } from '@/ee/lib/organizations/console-routes'
import { openCrisp } from '@/lib/crisp'
import { BookOpenIcon, CalendarIcon, ChevronDownIcon, ChevronsUpDownIcon, HeadsetIcon, HelpCircleIcon, LogOutIcon, PlusIcon, SettingsIcon } from '@/lib/icons'
import { SETTINGS_PARAM } from '@/lib/settings/settings-link'
import { docsUrl } from '@/lib/site'
import { WORKSPACE_PARAM } from '@/lib/workspace/workspace-header'

import { SquareLogo } from '../SquareLogo'
import type { OrganizationIdentity } from '../types'
import { useConsoleSignOut } from './useConsoleSignOut'

// `workspace` is their own, never a client's they entered from here. `appOrigin`: where it opens, when this address
// does not open it. `opensOrganization`: an account owns one at most, opened on Rerun's own address.
export type RailViewer = { name: string | null; email: string | null; photo: string | null; workspace?: { id: number; name: string | null; iconUrl: string | null } | null; appOrigin?: string; opensOrganization?: boolean }

const GLYPH = 'flex size-6 shrink-0 items-center justify-center'

export function OrganizationMenu({ organization, viewer }: { organization: OrganizationIdentity; viewer: RailViewer | null }) {
    const t = useTranslations('organization.menus')
    const identity = (
        <>
            <SquareLogo name={organization.name} iconUrl={organization.iconUrl} className="size-6 rounded-md" />
            <span className="truncate">{organization.name}</span>
        </>
    )
    const className = 'flex h-9 min-w-0 items-center gap-2 rounded-lg px-1.5 text-sm font-medium transition-colors duration-(--motion-fast) ease-standard hover:bg-accent data-[state=open]:bg-accent max-md:h-10'
    if (!viewer?.opensOrganization)
        return (
            <Link href={CONSOLE_HOME} className={className}>
                {identity}
            </Link>
        )
    return (
        <DropdownMenu modal={false}>
            <DropdownMenuTrigger aria-label={t('organization')} className={className}>
                {identity}
                <ChevronsUpDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-64">
                <DropdownMenuItem asChild className="gap-2.5 text-muted-foreground">
                    <Link href={START_PATH}>
                        <span className={GLYPH}>
                            <PlusIcon className="size-4" />
                        </span>
                        {t('newOrganization')}
                    </Link>
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    )
}

export function AccountMenuContent({ viewer, side }: { viewer: RailViewer; side: 'top' | 'bottom' }) {
    const t = useTranslations('organization.menus')
    const signOut = useConsoleSignOut()
    const { workspace, appOrigin = '' } = viewer
    const app = `${appOrigin}/${workspace ? `?${WORKSPACE_PARAM}=${workspace.id}` : ''}`
    const named = !!workspace?.name
    return (
        <DropdownMenuContent align="start" side={side} className="w-64">
            <DropdownMenuLabel className="flex items-center gap-2.5 font-normal">
                <CardAvatar src={viewer.photo} name={viewer.name ?? viewer.email ?? ''} className="size-8 text-xs" />
                <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{viewer.name ?? viewer.email}</span>
                    {viewer.name && viewer.email && <span className="block truncate text-xs text-muted-foreground">{viewer.email}</span>}
                </span>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {/* A full load: the app opens on the workspace the address names. */}
            <DropdownMenuItem asChild className="gap-2.5">
                <a href={app} onClick={() => track('console_back_to_workspace_clicked', {})}>
                    <SquareLogo name={workspace?.name ?? t('app')} iconUrl={workspace?.iconUrl ?? null} className="size-6 rounded-md text-[10px]" />
                    <span className="min-w-0 flex-1 truncate">{named ? t('backToWorkspace', { workspace: workspace.name! }) : t('backToApp')}</span>
                </a>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="gap-2.5">
                <a href={`${app}${workspace ? '&' : '?'}${SETTINGS_PARAM}=account`}>
                    <span className={GLYPH}>
                        <SettingsIcon className="size-4" />
                    </span>
                    {t('accountSettings')}
                </a>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="gap-2.5 text-muted-foreground" onSelect={() => void signOut()}>
                <span className={GLYPH}>
                    <LogOutIcon className="size-4" />
                </span>
                {t('signOut')}
            </DropdownMenuItem>
        </DropdownMenuContent>
    )
}

export function AccountMenu({ viewer }: { viewer: RailViewer | null }) {
    const t = useTranslations('organization.menus')
    if (!viewer)
        return (
            <span className="flex h-8 min-w-0 flex-1 items-center gap-2 px-1">
                <Skeleton className="size-6 rounded-full" />
                <Skeleton className="h-3.5 w-24" />
            </span>
        )
    const name = viewer.name ?? viewer.email ?? ''
    return (
        <DropdownMenu modal={false}>
            <DropdownMenuTrigger aria-label={t('account', { name })} className="-ms-1 flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-1 text-start text-sm transition-colors duration-(--motion-fast) ease-standard hover:bg-accent data-[state=open]:bg-accent">
                <CardAvatar src={viewer.photo} name={name} className="size-6 text-[10px]" />
                <span className="min-w-0 flex-1 truncate">{name}</span>
                <ChevronDownIcon className="size-3.5 shrink-0 text-muted-foreground" />
            </DropdownMenuTrigger>
            <AccountMenuContent viewer={viewer} side="top" />
        </DropdownMenu>
    )
}

export function HelpMenuContent({ email, side }: { email: string | null; side: 'top' | 'bottom' }) {
    const t = useTranslations('organization.menus')
    return (
        <DropdownMenuContent align="end" side={side} className="w-60">
            <HelpLink href={AGENCY_CALL_URL} icon={<CalendarIcon className="size-4" />}>
                {t('call')}
            </HelpLink>
            <DropdownMenuSeparator />
            {SUPPORT_CHAT_ENABLED && (
                <DropdownMenuItem onSelect={() => openCrisp(email)} className="gap-2 text-muted-foreground">
                    <HeadsetIcon className="size-4" />
                    {t('support')}
                </DropdownMenuItem>
            )}
            <HelpLink href={docsUrl('/organizations')} icon={<BookOpenIcon className="size-4" />} className="text-muted-foreground">
                {t('docs')}
            </HelpLink>
        </DropdownMenuContent>
    )
}

function HelpLink({ href, icon, className = '', children }: { href: string; icon: ReactNode; className?: string; children: ReactNode }) {
    return (
        <DropdownMenuItem asChild className={`gap-2 ${className}`}>
            <a href={href} target="_blank" rel="noopener noreferrer">
                {icon}
                {children}
            </a>
        </DropdownMenuItem>
    )
}

export function HelpMenu({ email }: { email: string | null }) {
    const t = useTranslations('organization.menus')
    return (
        <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="shrink-0 px-2 text-muted-foreground hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground">
                    <HelpCircleIcon className="size-4" />
                    {t('help')}
                </Button>
            </DropdownMenuTrigger>
            <HelpMenuContent email={email} side="top" />
        </DropdownMenu>
    )
}
