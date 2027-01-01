'use client'

import { track } from '@rerun/analytics/client'
import { SUPPORT_CHAT_ENABLED } from '@rerun/cloud/support'
import { useTranslations } from 'next-intl'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject, type SyntheticEvent } from 'react'

import { Button } from '@/components/ui/button'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { CONSOLE_SECTIONS, consoleSectionOf } from '@/ee/lib/organizations/console-routes'
import { openCrisp } from '@/lib/crisp'
import { LockIcon } from '@/lib/icons'

import { useConsole, useWriteBlock } from '../ConsoleProvider'
import type { OrganizationRole, WriteBlock } from '../types'

// `element` is what was pressed, null when the control hands no event.
type Hold = (block: WriteBlock, element: Element | null) => void
const HoldContext = createContext<Hold>(() => {})

// Safari gives a button no focus on a click, and a dropped file gives none anywhere.
const focused = () => (document.activeElement === document.body ? null : document.activeElement)

// A change this person may not make is never greyed: its button stays live, and pressing it says why under it, with the
// way out when they can take it.
export function WriteGuardProvider({ children }: { children: ReactNode }) {
    const [held, setHeld] = useState<WriteBlock | null>(null)
    const [open, setOpen] = useState(false)
    const anchor = useRef<Element>(null)
    const pressed = useRef<Element>(null)
    useEffect(() => {
        const remember = ({ target }: Event) => {
            if (target instanceof Element) pressed.current = target
        }
        document.addEventListener('pointerdown', remember, true)
        document.addEventListener('drop', remember, true)
        return () => {
            document.removeEventListener('pointerdown', remember, true)
            document.removeEventListener('drop', remember, true)
        }
    }, [])
    const section = consoleSectionOf(usePathname())
    const hold = useCallback<Hold>(
        (block, element) => {
            anchor.current = element ?? focused() ?? (pressed.current?.isConnected ? pressed.current : document.body)
            setHeld(block)
            setOpen(true)
            track('console_blocked_note_shown', { reason: block === 'suspended' ? 'suspended' : 'admin_only', page: section ?? 'getting-started' })
        },
        [section],
    )
    return (
        <HoldContext.Provider value={hold}>
            {children}
            <Popover open={open} onOpenChange={setOpen}>
                <PopoverAnchor virtualRef={anchor as RefObject<Element>} />
                <PopoverContent role="status" align="start" className="flex w-80 max-w-[calc(100vw-1.5rem)] flex-col gap-3 px-4 py-3.5">
                    {held && <WriteNote block={held} onClose={() => setOpen(false)} />}
                </PopoverContent>
            </Popover>
        </HoldContext.Provider>
    )
}

function WriteNote({ block, onClose }: { block: WriteBlock; onClose: () => void }) {
    const t = useTranslations('organization.held')
    const { role, suspendedBy, adminName, brand, viewer } = useConsole()
    const byBilling = suspendedBy === 'billing'
    const askAdmin = adminName ? t('askAdmin', { name: adminName }) : t('askAnAdmin')
    const line = block === 'ownerOnly' ? askAdmin : !byBilling ? t('rerun') : role === 'owner' ? t('billingAdmin') : adminName ? t('billingMember', { name: adminName }) : t('billingAnyMember')
    return (
        <>
            <div className="flex gap-2.5">
                <LockIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-medium text-pretty">{block === 'ownerOnly' ? t('adminOnly') : t('suspended', { organization: brand.name })}</p>
                    <p className="text-xs text-pretty text-muted-foreground">{line}</p>
                </div>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={onClose}>
                    {t('gotIt')}
                </Button>
                {block === 'suspended' && byBilling && role === 'owner' && (
                    <Button variant="outline" size="sm" asChild>
                        <Link href={CONSOLE_SECTIONS.billing!} onClick={onClose}>
                            {t('toBilling')}
                        </Link>
                    </Button>
                )}
                {block === 'suspended' && !byBilling && SUPPORT_CHAT_ENABLED && (
                    <Button variant="outline" size="sm" onClick={() => openCrisp(viewer.email)}>
                        {t('contact')}
                    </Button>
                )}
            </div>
        </>
    )
}

// `guard(run)` is the handler of a change: it runs it, or says why not under what was pressed. `field` goes on an input,
// which then reads without being typed into. `allow(run)` is for a control that hands no event (a switch, a select, a
// menu row): the note points at what has the focus, or was pressed last.
export function useWriteGuard(min: OrganizationRole = 'admin') {
    return useHeldBy(useWriteBlock(min))
}

export type WriteGuard = ReturnType<typeof useHeldBy>

// For a view that is handed its block instead of reading the console (the site's demo has none).
export function useHeldBy(block: WriteBlock | null) {
    const hold = useContext(HoldContext)
    return useMemo(
        () => ({
            block,
            guard:
                <Args extends unknown[]>(run: (...args: Args) => void) =>
                (event: SyntheticEvent, ...args: Args) => {
                    if (!block) return run(...args)
                    event.preventDefault()
                    hold(block, event.currentTarget)
                },
            allow:
                <Args extends unknown[]>(run: (...args: Args) => void) =>
                (...args: Args) => {
                    if (!block) return run(...args)
                    hold(block, null)
                },
            field: block ? { readOnly: true, onClick: (event: SyntheticEvent) => hold(block, event.currentTarget) } : {},
        }),
        [block, hold],
    )
}
