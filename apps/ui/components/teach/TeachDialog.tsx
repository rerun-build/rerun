'use client'

import type { ReactNode } from 'react'

import { PanelDialogContent } from '@/components/dialogs/PanelDialogContent'
import { Dialog } from '@/components/ui/dialog'

export function TeachDialog({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
    return (
        <Dialog open={open} onOpenChange={next => !next && onClose()}>
            <PanelDialogContent aria-describedby={undefined} className="max-h-[min(40rem,85dvh)] max-sm:h-auto sm:h-auto sm:max-w-md">{children}</PanelDialogContent>
        </Dialog>
    )
}
