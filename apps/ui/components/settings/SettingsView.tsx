'use client'

import type { SettingsEntry } from '@/components/settings/settings-entry'
import type { SettingsSubPage } from '@/components/settings/settings-sub-page'
import { SettingsNav, SettingsPhoneList, useSettingsText, type SettingsNavProps } from '@/components/settings/SettingsNav'
import { SettingsPageFrame } from '@/components/settings/SettingsPageFrame'
import { PanelSteps } from '@/components/ui/panel-steps'
import { ChevronLeft } from '@/lib/icons'
import { useCoverBoard } from '@/stores/board-cover.store'
import { MOTION, SLIDE } from '@rerun/ui/motion'
import { useIsMobile } from '@rerun/ui/primitives'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useEffectEvent, useState, type CSSProperties, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

type SettingsViewProps = Omit<SettingsNavProps, 'active'> & {
    open: boolean
    // The page shown; none on a phone's list.
    entry: SettingsEntry | undefined
    subPage: SettingsSubPage | null
    children: ReactNode
}

// What stays open over the settings and takes Escape for itself. The settings are a dialog too, for
// the app's own keys (the Chief of Staff's column, the board, push to talk), so they are left out.
const OPEN_LAYER = '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]'
const SETTINGS_VIEW = '[data-settings-view]'

const layerOverSettings = () => Array.from(document.querySelectorAll(OPEN_LAYER)).some(layer => !layer.matches(SETTINGS_VIEW))

// The settings' column takes the width the app's list was given, so it slides in over it.
function readListWidth(): string | undefined {
    const split = document.querySelector<HTMLElement>('[data-foreman-split]')
    return split?.style.getPropertyValue('--simple-list-w') || undefined
}

// Escape gives the app back, unless a layer opened from the page (a menu, a confirmation) takes it.
// Focus comes back to where it was before.
function useLeaveKeys(open: boolean, onClose: () => void) {
    const leave = useEffectEvent(onClose)
    useEffect(() => {
        if (!open) return
        const before = document.activeElement instanceof HTMLElement ? document.activeElement : null
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented || layerOverSettings()) return
            event.preventDefault()
            leave()
        }
        window.addEventListener('keydown', onKey)
        return () => {
            window.removeEventListener('keydown', onKey)
            if (before?.isConnected) before.focus({ preventScroll: true })
        }
    }, [open])
}

/**
 * Settings as a page in the shell's frame, over the app left as it is: the sidebar's column slides to
 * the settings' navigation and the work surface shows the page. "Back to app" or Escape gives the app
 * back on the same coworker and tab. A phone covers the app: the side's list, then one page.
 */
export function SettingsView({ open, entry, subPage, children, ...nav }: SettingsViewProps) {
    const phone = useIsMobile()
    const [listWidth, setListWidth] = useState<string | undefined>()
    useLeaveKeys(open, nav.onClose)

    useEffect(() => {
        if (!open) return
        // eslint-disable-next-line react-hooks/set-state-in-effect -- read from the app's frame as the settings open over it
        setListWidth(readListWidth())
        requestAnimationFrame(() => (document.querySelector<HTMLElement>(`${SETTINGS_VIEW} [aria-current="page"]`) ?? document.querySelector<HTMLElement>(`${SETTINGS_VIEW} button`))?.focus({ preventScroll: true }))
    }, [open])

    const view = phone ? <PhoneSettings open={open} entry={entry} subPage={subPage} nav={nav}>{children}</PhoneSettings> : <FrameSettings open={open} entry={entry} subPage={subPage} nav={nav} listWidth={listWidth}>{children}</FrameSettings>
    return (
        <>
            {open && <CoverBoardWhileOpen />}
            {createPortal(view, document.body)}
        </>
    )
}

// The board under the settings is not seen: it stops moving and its keys stop, as under a dialog.
function CoverBoardWhileOpen() {
    useCoverBoard()
    return null
}

// A dialog for the app's keys, as the dialog it replaces was. Focusable, so a click on an empty spot
// keeps the focus inside instead of handing it to the page under it.
function useDialogProps(scope: SettingsNavProps['scope']) {
    const { scopeTitle } = useSettingsText()
    return { 'data-settings-view': true, role: 'dialog', 'aria-modal': true, 'aria-label': scopeTitle(scope), tabIndex: -1 } as const
}

type LayoutProps = { open: boolean; entry: SettingsEntry | undefined; subPage: SettingsSubPage | null; nav: Omit<SettingsNavProps, 'active'>; children: ReactNode }

function FrameSettings({ open, entry, subPage, nav, listWidth, children }: LayoutProps & { listWidth: string | undefined }) {
    const dialog = useDialogProps(nav.scope)
    return (
        <AnimatePresence initial={false} custom={open ? 1 : -1}>
            {open && (
                <div key="settings" {...dialog} className="pointer-events-none fixed outline-none inset-x-0 top-(--shell-titlebar-h) bottom-0 z-50 flex text-foreground" style={{ '--simple-list-w': listWidth } as CSSProperties}>
                    <motion.aside custom={1} {...SLIDE} className="pointer-events-auto h-full w-[var(--simple-list-w,18rem)] shrink-0 bg-shell-frame [--accent:var(--shell-hover)]">
                        <SettingsNav {...nav} active={entry?.id ?? null} />
                    </motion.aside>
                    <motion.div {...MOTION.fade} className="pointer-events-auto flex min-w-0 flex-1 bg-shell-frame pt-2 pe-2 pb-2">
                        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-shell bg-background shadow-shell [--background:var(--shell-surface)] [--border:var(--shell-line)]">
                            {entry && (
                                <SettingsPageFrame entry={entry} subPage={subPage}>
                                    {children}
                                </SettingsPageFrame>
                            )}
                        </div>
                    </motion.div>
                </div>
            )}
        </AnimatePresence>
    )
}

function PhoneSettings({ open, entry, subPage, nav, children }: LayoutProps) {
    const { scopeTitle } = useSettingsText()
    const dialog = useDialogProps(nav.scope)
    return (
        <AnimatePresence>
            {open && (
                <motion.div key="settings" {...dialog} {...MOTION.lift} className="fixed outline-none inset-x-0 top-(--shell-titlebar-h) bottom-0 z-50 flex flex-col bg-background pt-[env(safe-area-inset-top)] text-foreground">
                    <PanelSteps stepKey={entry?.id ?? 'list'} depth={entry ? 1 : 0}>
                        {entry ? (
                            <div className="flex min-h-0 flex-1 flex-col">
                                <div className="flex h-12 shrink-0 items-center px-2">
                                    <button type="button" onClick={() => nav.onSelect(null)} className="flex h-9 items-center gap-1 rounded-lg px-2 text-sm text-muted-foreground transition-colors duration-(--motion-fast) ease-standard hover:bg-accent hover:text-foreground">
                                        <ChevronLeft className="size-4 shrink-0 rtl:rotate-180" />
                                        {scopeTitle(nav.scope)}
                                    </button>
                                </div>
                                <SettingsPageFrame entry={entry} subPage={subPage} compact>
                                    {children}
                                </SettingsPageFrame>
                            </div>
                        ) : (
                            <SettingsPhoneList {...nav} />
                        )}
                    </PanelSteps>
                </motion.div>
            )}
        </AnimatePresence>
    )
}
