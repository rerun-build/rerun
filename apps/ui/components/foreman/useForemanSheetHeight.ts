'use client'

import { useEffect, type RefObject } from 'react'
import { useIsMobile } from '@rerun/ui/primitives/use-is-mobile'

import { FOREMAN_COLUMN_QUERY } from '@/lib/foreman-open'

/**
 * Below `md` the Foreman is a sheet as tall as what it carries: the message stack plus the footer.
 * The sum is written to `--foreman-sheet-h` directly on the panel, without going through state, so
 * the sheet follows streaming without re-rendering the column on every token. The floor and ceiling
 * are in the panel's CSS `clamp`. The footer alone also goes to `--foreman-sheet-slot-h`: pulled to
 * a detent, the sheet never goes below it, otherwise the footer would lose its button there.
 */
export function useForemanSheetHeight({ panelRef, stackEl, slotEl }: { panelRef: RefObject<HTMLElement | null>; stackEl: HTMLElement | null; slotEl: HTMLElement | null }) {
    const isMobile = useIsMobile(FOREMAN_COLUMN_QUERY)

    useEffect(() => {
        const panel = panelRef.current
        if (!isMobile || !panel || !stackEl || !slotEl) return
        const publish = () => {
            const border = panel.offsetHeight - panel.clientHeight
            panel.style.setProperty('--foreman-sheet-h', `${stackEl.offsetHeight + slotEl.offsetHeight + border}px`)
            panel.style.setProperty('--foreman-sheet-slot-h', `${slotEl.offsetHeight + border}px`)
        }
        publish()
        const observer = new ResizeObserver(publish)
        observer.observe(stackEl)
        observer.observe(slotEl)
        return () => {
            observer.disconnect()
            panel.style.removeProperty('--foreman-sheet-h')
            panel.style.removeProperty('--foreman-sheet-slot-h')
        }
    }, [isMobile, panelRef, stackEl, slotEl])
}
