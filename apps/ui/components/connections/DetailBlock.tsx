import type { ReactNode } from 'react'

import { PanelSection } from '@/components/ui/panel-list'

export function DetailBlock({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
    return (
        <PanelSection label={title} aside={aside}>
            {children}
        </PanelSection>
    )
}
