'use client'

import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { useIsMobile } from '@rerun/ui/primitives/use-is-mobile'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

// Where the Brain's sidebar sits (a column on a desktop, a drawer on a phone) and its search, which
// ⌘K opens even before the drawer has mounted the sidebar.
export function useBrainSidebarFrame() {
    const isMobile = useIsMobile()
    const [drawerOpen, setDrawerOpen] = useState(false)
    const [searchOpen, setSearchOpen] = useState(false)
    const searchRef = useRef<HTMLInputElement>(null)
    const focusSearchOnOpenRef = useRef(false)
    const isMobileRef = useRef(isMobile)
    useEffect(() => {
        isMobileRef.current = isMobile
    })

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key?.toLowerCase() !== 'k' || !(event.metaKey || event.ctrlKey)) return
            // The agent chat under the dialog also listens for ⌘K, to open a new conversation.
            event.preventDefault()
            event.stopPropagation()
            setDrawerOpen(true)
            setSearchOpen(true)
            // On a phone the sidebar is a Sheet, not mounted until it opens: the search takes the focus once it is there.
            if (!searchRef.current) focusSearchOnOpenRef.current = true
            searchRef.current?.focus()
            searchRef.current?.select()
        }
        window.addEventListener('keydown', onKey, true)
        return () => window.removeEventListener('keydown', onKey, true)
    }, [])

    // On a phone the drawer closes and its query with it; on a desktop the search stays until Escape.
    const closeAfterPick = useCallback(() => {
        setDrawerOpen(false)
        if (isMobileRef.current) setSearchOpen(false)
    }, [])
    const openDrawer = useCallback(() => setDrawerOpen(true), [])

    return { isMobile, drawerOpen, setDrawerOpen, searchOpen, setSearchOpen, searchRef, focusSearchOnOpenRef, closeAfterPick, openDrawer }
}

export function BrainSidebarFrame({ frame, title, children }: { frame: ReturnType<typeof useBrainSidebarFrame>; title: string; children: ReactNode }) {
    const { isMobile, drawerOpen, setDrawerOpen, setSearchOpen, searchRef, focusSearchOnOpenRef } = frame
    if (!isMobile) return <aside className="flex w-[248px] shrink-0 flex-col border-e border-border bg-muted/30">{children}</aside>
    return (
        <Sheet
            open={drawerOpen}
            onOpenChange={open => {
                setDrawerOpen(open)
                // The query lives in the sidebar, gone with the drawer.
                if (!open) setSearchOpen(false)
            }}
        >
            <SheetContent
                side="left"
                showCloseButton={false}
                aria-describedby={undefined}
                onOpenAutoFocus={event => {
                    event.preventDefault()
                    if (!focusSearchOnOpenRef.current) return
                    focusSearchOnOpenRef.current = false
                    searchRef.current?.focus()
                    searchRef.current?.select()
                }}
                className="gap-0 p-0 data-[side=left]:w-[85%] data-[side=left]:max-w-[300px]"
            >
                <SheetTitle className="sr-only">{title}</SheetTitle>
                {children}
            </SheetContent>
        </Sheet>
    )
}
