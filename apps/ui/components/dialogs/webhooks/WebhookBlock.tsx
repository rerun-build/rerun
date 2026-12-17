import type { ReactNode } from 'react'

import { PANEL_CARD } from '@/components/ui/panel-row'
import { cn } from '@/lib/utils'

// The one block every list of the dialog sits in, the surface of the kit's lists.
export function WebhookBlock({ children, className }: { children: ReactNode; className?: string }) {
    return <div className={cn('min-w-0 overflow-hidden', PANEL_CARD, className)}>{children}</div>
}
