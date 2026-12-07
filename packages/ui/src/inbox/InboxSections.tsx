'use client'

import type { ReactNode } from 'react'

import { useKitTranslations } from '../locale'
import type { ShownSection } from './sections'
import type { InboxEntry } from './types'
import { useDeferredRows } from './useDeferredRows'

export function InboxSections<T extends InboxEntry>({ sections, startWithAllRows, revealAll, renderRow }: { sections: ShownSection<T>[]; startWithAllRows: boolean; revealAll: boolean; renderRow: (item: T) => ReactNode }) {
    const t = useKitTranslations()
    let budget = useDeferredRows(startWithAllRows, revealAll)
    return sections.map(section => {
        if (budget <= 0) return null
        const rows = section.items.slice(0, budget)
        budget -= rows.length
        return (
            <section key={section.key} data-section={section.key} className="flex flex-col">
                <h3 className="px-2 pt-2 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">{t(`inbox.sections.${section.key}`)}</h3>
                {rows.map(renderRow)}
            </section>
        )
    })
}
