'use client'

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'

import { sectionsOf } from './sections'
import type { InboxEntry } from './types'

/** The list's sections, the one its chips show as current, the jump to a chip's section and where the list was left. */
export function useSectionNavigation<T extends InboxEntry>(items: T[], listEl: HTMLDivElement | null, cardOpen: boolean, reducedMotion: boolean) {
    const [activeSection, setActiveSection] = useState<string | null>(null)
    // Back from a detail, the list is where it was left; a card opened afresh starts at its top.
    const listScrollRef = useRef(0)

    useEffect(() => {
        if (!cardOpen) listScrollRef.current = 0
    }, [cardOpen])

    useLayoutEffect(() => {
        if (listEl) listEl.scrollTop = listScrollRef.current
    }, [listEl])

    const sections = useMemo(() => sectionsOf(items), [items])
    const sectionKey = sections.map(section => section.key).join(',')

    // A short last section can never reach the top of the list: once scrolled to the bottom, it is the one shown.
    useEffect(() => {
        if (!listEl) return
        const onScroll = () => {
            listScrollRef.current = listEl.scrollTop
            const nodes = Array.from(listEl.querySelectorAll<HTMLElement>('[data-section]'))
            if (nodes.length === 0) return
            const atBottom = listEl.scrollTop > 0 && listEl.scrollTop + listEl.clientHeight >= listEl.scrollHeight - 4
            const current = atBottom ? nodes[nodes.length - 1] : (nodes.findLast(node => node.offsetTop <= listEl.scrollTop + 8) ?? nodes[0])
            setActiveSection(current.dataset.section ?? null)
        }
        onScroll()
        listEl.addEventListener('scroll', onScroll, { passive: true })
        return () => listEl.removeEventListener('scroll', onScroll)
    }, [listEl, sectionKey])

    const shownSection = sections.some(section => section.key === activeSection) ? activeSection : (sections[0]?.key ?? null)

    // A chip may name a section whose rows are not mounted yet: it mounts them all, then scrolls once the section is there.
    const [pendingJump, setPendingJump] = useState<string | null>(null)
    const jumpToSection = (title: string) => {
        setActiveSection(title)
        setPendingJump(title)
    }
    useLayoutEffect(() => {
        if (!pendingJump || !listEl) return
        const node = listEl.querySelector<HTMLElement>(`[data-section="${pendingJump}"]`)
        if (!node && sectionKey.split(',').includes(pendingJump)) return
        setPendingJump(null)
        if (node) listEl.scrollTo({ top: node.offsetTop, behavior: reducedMotion ? 'auto' : 'smooth' })
    }, [pendingJump, listEl, reducedMotion, sectionKey])

    return {
        sections,
        shownSection,
        jumpToSection,
        jumping: pendingJump !== null,
        // Back from a detail the list is scrolled where it was left: its rows are all needed at once.
        scrolledBack: listScrollRef.current > 0,
    }
}
