'use client'

import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useEffect, useState, type ReactNode } from 'react'

import { isRecord, isWhiteLabel } from '@rerun/contracts'

import { useBrand } from '@/components/brand/BrandProvider'
import { MENU_ICON, MENU_ROW } from '@/components/layout/workspace-menu/menu-surface'
import { DropdownMenuIcon, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { organizationEntryAction, type OrganizationEntry } from '@/ee/actions/organization-entry.actions'
import { CONSOLE_HOME, START_PATH } from '@/ee/lib/organizations/console-routes'
import { Building2 } from '@/lib/icons'
import { useSession } from '@/supabase/session/SessionProvider'

import { SquareLogo } from './SquareLogo'

const answers = new Map<string, OrganizationEntry | null>()
const storageKey = (userId: string) => `rerun:organization-entry:${userId}`

function remembered(userId: string): OrganizationEntry | null {
    const answered = answers.get(userId)
    if (answered !== undefined) return answered
    try {
        const kept: unknown = JSON.parse(localStorage.getItem(storageKey(userId)) ?? 'null')
        return isRecord(kept) && typeof kept.name === 'string' ? { name: kept.name, iconUrl: typeof kept.iconUrl === 'string' ? kept.iconUrl : null } : null
    } catch {
        return null
    }
}

function remember(userId: string, entry: OrganizationEntry | null): void {
    answers.set(userId, entry)
    try {
        if (entry) localStorage.setItem(storageKey(userId), JSON.stringify(entry))
        else localStorage.removeItem(storageKey(userId))
    } catch {}
}

// Mounted with the menu, so it draws what this browser last knew, and asks once per page load behind it.
// Someone of a team gets their console, the same row from a client's workspace and from their own; anyone
// else, on Rerun's own brand and in a workspace of their own (`offer`), gets the white label. The offer
// holds the row while the server answers, so the menu does not grow under the pointer: only someone of a
// team sees it turn into their console.
export function OrganizationMenuItem({ offer = false }: { offer?: boolean }) {
    const t = useTranslations('organization.nav')
    const { user, workspace } = useSession()
    const brand = useBrand()
    const userId = user?.id
    const [entry, setEntry] = useState<OrganizationEntry | null>(() => (userId ? remembered(userId) : null))

    useEffect(() => {
        if (!userId) return
        const answered = answers.get(userId)
        if (answered !== undefined) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setEntry(answered)
            return
        }
        let left = false
        organizationEntryAction().then(
            answer => {
                remember(userId, answer)
                if (!left) setEntry(answer)
            },
            () => {},
        )
        return () => {
            left = true
        }
    }, [userId])

    if (!userId) return null
    if (entry)
        return (
            <EntryRow href={CONSOLE_HOME} icon={<SquareLogo name={entry.name} iconUrl={entry.iconUrl} className="size-4 rounded text-[8px]" />} hint={t('consoleHint')}>
                {t(workspace?.organization_id ? 'backToConsole' : 'console', { organization: entry.name })}
            </EntryRow>
        )
    if (offer && !isWhiteLabel(brand))
        return (
            <EntryRow href={START_PATH} icon={<Building2 />} hint={t('offerHint')}>
                {t('offer')}
            </EntryRow>
        )
    return null
}

function EntryRow({ href, icon, hint, children }: { href: string; icon: ReactNode; hint: string; children: ReactNode }) {
    return (
        <DropdownMenuItem asChild className={MENU_ROW}>
            <Link href={href}>
                <DropdownMenuIcon pose="lift" className={MENU_ICON}>
                    {icon}
                </DropdownMenuIcon>
                <span className="min-w-0 flex-1 truncate">{children}</span>
                <span className="shrink-0 text-xs text-muted-foreground">{hint}</span>
            </Link>
        </DropdownMenuItem>
    )
}
