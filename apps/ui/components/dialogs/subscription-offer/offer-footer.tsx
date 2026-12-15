'use client'

import type { ReactNode } from 'react'

import { DialogFooter } from '@/components/ui/dialog'

export function OfferFooter({ children }: { children: ReactNode }) {
    return <DialogFooter className="-mx-6 -mb-6 mt-auto border-t bg-muted/50 px-6 py-4 sm:-mx-8 sm:-mb-8 sm:items-center sm:px-8">{children}</DialogFooter>
}
