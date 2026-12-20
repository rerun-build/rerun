'use client'

import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { useEffect, useState } from 'react'

import { isWhiteLabel } from '@rerun/contracts'

import { useBrand } from '@/components/brand/BrandProvider'
import { MENU_ICON, MENU_ROW } from '@/components/layout/workspace-menu/menu-surface'
import { DropdownMenuIcon, DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { inOrganizationTeamAction } from '@/ee/actions/organization-entry.actions'
import { CONSOLE_HOME, START_PATH } from '@/ee/lib/organizations/console-routes'
import { Building2 } from '@/lib/icons'
import { useSession } from '@/supabase/session/SessionProvider'

const answers = new Map<string, boolean>()
const storageKey = (userId: string) => `rerun:organization-team:${userId}`

function remembered(userId: string): boolean {
    try {
        return answers.get(userId) ?? localStorage.getItem(storageKey(userId)) === '1'
    } catch {
        return false
    }
}

function remember(userId: string, inTeam: boolean): void {
    answers.set(userId, inTeam)
    try {
        if (inTeam) localStorage.setItem(storageKey(userId), '1')
        else localStorage.removeItem(storageKey(userId))
    } catch {}
}

// Mounted with the menu, so it draws what this browser last knew, and asks once per page load behind it.
// Someone of a team gets their console; anyone else, on Rerun's own brand and in a workspace of their
// own (`offer`), gets the white label. The offer holds the row while the server answers, so the menu
// does not grow under the pointer: only someone of a team sees it turn into their console.
export function OrganizationMenuItem({ offer = false }: { offer?: boolean }) {
    const t = useTranslations('organization.nav')
    const { user } = useSession()
    const brand = useBrand()
    const userId = user?.id
    const [inTeam, setInTeam] = useState<boolean | null>(() => (userId && remembered(userId) ? true : null))

    useEffect(() => {
        if (!userId) return
        if (answers.has(userId)) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setInTeam(answers.get(userId)!)
            return
        }
        let left = false
        inOrganizationTeamAction().then(
            answer => {
                remember(userId, answer)
                if (!left) setInTeam(answer)
            },
            () => {},
        )
        return () => {
            left = true
        }
    }, [userId])

    if (!userId) return null
    if (inTeam)
        return (
            <DropdownMenuItem asChild className={MENU_ROW}>
                <Link href={CONSOLE_HOME}>
                    <DropdownMenuIcon pose="lift" className={MENU_ICON}>
                        <Building2 />
                    </DropdownMenuIcon>
                    {t('label')}
                </Link>
            </DropdownMenuItem>
        )
    if (offer && !isWhiteLabel(brand))
        return (
            <DropdownMenuItem asChild className={MENU_ROW}>
                <Link href={START_PATH}>
                    <DropdownMenuIcon pose="lift" className={MENU_ICON}>
                        <Building2 />
                    </DropdownMenuIcon>
                    {t('offer')}
                </Link>
            </DropdownMenuItem>
        )
    return null
}
